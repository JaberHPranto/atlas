import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { vault } from "@/core/platform";
import type { AiSettings, AiStatus } from "@/core/platform/types";

const aiKeys = {
  status: ["ai", "status"] as const,
  models: ["ai", "models"] as const,
};

/** The AI settings, where Claude Code is, whether a key is set, and if AI can answer. */
export const useAiStatus = () =>
  useQuery({ queryKey: aiKeys.status, queryFn: () => vault.aiStatus() });

/** OpenRouter's models; fetched only when asked for, and kept for the session. */
export const useAiModels = (enabled: boolean) =>
  useQuery({
    queryKey: aiKeys.models,
    queryFn: () => vault.aiModels(),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
  });

function useStatusMutation<T>(run: (input: T) => Promise<AiStatus>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (status) => client.setQueryData(aiKeys.status, status),
  });
}

export const useAiConfigure = () =>
  useStatusMutation((ai: AiSettings) => vault.aiConfigure(ai));

/** Saves the OpenRouter key (null removes it). */
export const useAiSetKey = () =>
  useStatusMutation((key: string | null) => vault.aiSetKey(key));

export const useAiTest = () =>
  useMutation({ mutationFn: () => vault.aiTest() });
