import api from './api.service';
import { API_ENDPOINTS } from '@/config/api.config';
import { PointsBadges, PointsHistory, PointsSummary } from '@/types/points.types';

export const pointsService = {
  async getMyPoints(): Promise<PointsSummary> {
    const response = await api.get<PointsSummary>(API_ENDPOINTS.POINTS.ME);
    return response.data;
  },

  async getMyBadges(): Promise<PointsBadges> {
    const response = await api.get<PointsBadges>(API_ENDPOINTS.POINTS.BADGES);
    return response.data;
  },

  async getMyHistory(): Promise<PointsHistory> {
    const response = await api.get<PointsHistory>(API_ENDPOINTS.POINTS.HISTORY);
    return response.data;
  },
};
