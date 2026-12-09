import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChatLog } from './entities/chat-log.entity';
import { SearchService } from '../search/search.service';
import { LlmService } from './llm.service';
import { UnansweredQuestion } from '../admin/entities/unanswered-question.entity';
import { Observable, Subject } from 'rxjs';

@Injectable()
export class ChatService {
  private static readonly HISTORY_LIMIT = 10;

  constructor(
    private searchService: SearchService,
    private llmService: LlmService,
    @InjectRepository(ChatLog) private chatLogRepo: Repository<ChatLog>,
    @InjectRepository(UnansweredQuestion) private unansweredRepo: Repository<UnansweredQuestion>,
  ) {}

  sendMessage(
    question: string,
    sessionId: string,
    userId: string | null,
  ): Observable<any> {
    const subject = new Subject<any>();
    
    (async () => {
      try {
        const normalizedQuery = await this.llmService.normalizeQuestion(question);

        const searchResult = await this.searchService.search({
          query: normalizedQuery,
          topK: 5,
          sessionId,
        }, { includeContext: true });

        const allChunks = searchResult.data.chunks;

        const chunks = allChunks.length > 0
        ? allChunks.filter(
          (chunk: any) => chunk.score >= allChunks[0].score * 0.3 //상대 임계값 적용
        ) : [];

        // 최근 대화 10개(메시지 기준 = Q/A 5쌍)를 가져온 뒤 시간순으로 되돌린다.
        // user/assistant 로그는 같은 트랜잭션에서 저장되어 createdAt 이 같을 수 있으므로 id 로 순서를 보장한다.
        const recentLogs = await this.chatLogRepo.find({
          where: { sessionId },
          order: { createdAt: 'DESC', id: 'DESC' },
          take: ChatService.HISTORY_LIMIT,
        });
        const previousLogs = recentLogs.reverse();
        // 질문이 잘려나간 assistant 메시지로 시작하지 않도록 맨 앞의 assistant 로그는 제외한다.
        while (previousLogs.length > 0 && previousLogs[0].role === 'assistant') {
          previousLogs.shift();
        }
        const previousMessages = previousLogs.map(log => ({
          role: log.role as 'user' | 'assistant',
          content: log.message,
        }));

        let assistantMessage = '';

        await this.llmService.streamAnswer(
          question,
          chunks,
          previousMessages,
          (text) => {
            assistantMessage += text;
            subject.next({data: { type: 'chunk', text }});
          },
          async (type) => {

            const references = type === 'success'
              ? chunks.map(chunk => ({
                  title: chunk.docTitle,
                  url: chunk.url,
                  section: chunk.heading,
                }))
              : [];

            await this.chatLogRepo.save([
              { sessionId, userId, message: question, role: 'user' },
              { sessionId, userId, message: assistantMessage, referencesJson: references, role: 'assistant', responseType: type },
            ]);

            if (type === 'no_document') {
              
              const existing = await this.unansweredRepo.findOne({
                where: { question: normalizedQuery }
              });

              if (existing) {
                await this.unansweredRepo.update(existing.id, {
                  frequency: existing.frequency + 1,
                  updatedAt: new Date(),
                });
              } else {
                await this.unansweredRepo.save({
                  question: normalizedQuery,
                  reason: 'no_document',
                  status: 'unresolved',
                  frequency: 1,
                });
              }
            }

            subject.next({data: {type: 'done', references}});
            subject.complete();
          },
        );
      } catch(err) {
        subject.next({data: {type: 'chunk', text:'오류가 발생했습니다. 다시 시도해주세요.'}});
        subject.next({data: {type: 'done', references: [] }});
        subject.complete();
      }
    })();
    return subject.asObservable();
  }
}
