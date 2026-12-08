import { API_ENDPOINTS } from '@/config/api.config';
import api from './api.service';

export interface ErdSettings {
  /** Students may author their own ERD questions. Off unless staff enable it. */
  student_authoring_enabled: boolean;
}

/** Tiered-badge pilot settings. Staff can read them; only admins can save. */
export interface TierSettingsUpdate {
  /** Qualifying solves for Basic, Intermediate, Advanced, Master (strictly increasing). */
  thresholds: number[];
  /** The pilot's single-tier (control) class groups: no tiers shown, no tier stars. */
  single_tier_class_groups: string[];
  /** When the course ended (ISO datetime), for the Top Ranker badge. Null = not ended. */
  course_ended_at: string | null;
}

export interface TierSettings extends TierSettingsUpdate {
  /** Class groups of active students, to choose from. */
  class_groups: string[];
}

export const settingsService = {
  async getTierSettings(): Promise<TierSettings> {
    const res = await api.get<TierSettings>(API_ENDPOINTS.SETTINGS.TIERS);
    return res.data;
  },

  async updateTierSettings(body: TierSettingsUpdate): Promise<TierSettings> {
    const res = await api.put<TierSettings>(API_ENDPOINTS.SETTINGS.TIERS, body);
    return res.data;
  },

  async getErdSettings(): Promise<ErdSettings> {
    const res = await api.get<ErdSettings>(API_ENDPOINTS.SETTINGS.ERD);
    return res.data;
  },

  async updateErdSettings(body: ErdSettings): Promise<ErdSettings> {
    const res = await api.put<ErdSettings>(API_ENDPOINTS.SETTINGS.ERD, body);
    return res.data;
  },
};
