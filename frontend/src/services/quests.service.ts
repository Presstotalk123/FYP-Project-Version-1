import api from './api.service';
import { API_ENDPOINTS } from '@/config/api.config';
import {
  QuestDifficulty,
  QuestGenerateResult,
  QuestIn,
  QuestResults,
  QuestStaffDetail,
  QuestStaffSummary,
  QuestTopicOption,
  StudentQuestDetail,
  StudentQuestSummary,
} from '@/types/quest.types';

const Q = API_ENDPOINTS.QUESTS;

export const questsService = {
  async getTopics(): Promise<QuestTopicOption[]> {
    return (await api.get<QuestTopicOption[]>(Q.TOPICS)).data;
  },

  // --- Students ---
  async list(): Promise<StudentQuestSummary[]> {
    return (await api.get<StudentQuestSummary[]>(Q.LIST)).data;
  },

  async get(id: number): Promise<StudentQuestDetail> {
    return (await api.get<StudentQuestDetail>(Q.DETAIL(id))).data;
  },

  async start(id: number): Promise<StudentQuestDetail> {
    return (await api.post<StudentQuestDetail>(Q.START(id))).data;
  },

  async revealHint(id: number, attemptId: number, questionId: number): Promise<{ question_id: number; hint: string; stars_spent: number }> {
    return (await api.post(Q.HINT(id, attemptId), { question_id: questionId })).data;
  },

  /** answers: question id -> chosen option index. */
  async submit(id: number, attemptId: number, answers: Record<number, number>): Promise<StudentQuestDetail> {
    return (await api.post<StudentQuestDetail>(Q.SUBMIT(id, attemptId), { answers })).data;
  },

  // --- Staff ---
  async listForStaff(): Promise<QuestStaffSummary[]> {
    return (await api.get<QuestStaffSummary[]>(Q.MANAGE)).data;
  },

  async getForStaff(id: number): Promise<QuestStaffDetail> {
    return (await api.get<QuestStaffDetail>(Q.MANAGE_DETAIL(id))).data;
  },

  async create(data: QuestIn): Promise<QuestStaffDetail> {
    return (await api.post<QuestStaffDetail>(Q.MANAGE, data)).data;
  },

  async update(id: number, data: QuestIn): Promise<QuestStaffDetail> {
    return (await api.put<QuestStaffDetail>(Q.MANAGE_DETAIL(id), data)).data;
  },

  async setPublished(id: number, published: boolean): Promise<QuestStaffDetail> {
    return (await api.post<QuestStaffDetail>(Q.MANAGE_PUBLISH(id), { published })).data;
  },

  /** Show the answers to students and close the quest. Can't be undone. */
  async releaseAnswers(id: number): Promise<QuestStaffDetail> {
    return (await api.post<QuestStaffDetail>(Q.MANAGE_RELEASE(id))).data;
  },

  async remove(id: number): Promise<void> {
    await api.delete(Q.MANAGE_DETAIL(id));
  },

  async results(id: number): Promise<QuestResults> {
    return (await api.get<QuestResults>(Q.MANAGE_RESULTS(id))).data;
  },

  async generate(file: File, numQuestions: number, difficulty: QuestDifficulty): Promise<QuestGenerateResult> {
    const body = new FormData();
    body.append('file', file);
    body.append('num_questions', String(numQuestions));
    body.append('difficulty', difficulty);
    return (await api.post<QuestGenerateResult>(Q.GENERATE, body, { timeout: 240000 })).data;
  },
};
