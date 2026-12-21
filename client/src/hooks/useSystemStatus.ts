import { useQuery } from '@tanstack/react-query';
import { healthApi } from '@/services/api/health';

export function useHealth() {
  return useQuery({
    queryKey: ['health', 'live'],
    queryFn: ({ signal }) => healthApi.live(signal),
  });
}

export function useReadiness() {
  return useQuery({
    queryKey: ['health', 'ready'],
    queryFn: ({ signal }) => healthApi.ready(signal),
    retry: false,
  });
}
