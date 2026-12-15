import { describe, expect, it } from "vitest";
import type { AiModel, Chat } from "@/core/platform";
import {
  chatModelFor,
  filterModels,
  modelLabel,
  takesPictures,
} from "./models";

const MODELS: AiModel[] = [
  {
    id: "anthropic/claude-sonnet-4.5",
    name: "Anthropic: Claude Sonnet 4.5",
    vision: true,
  },
  { id: "deepseek/deepseek-chat", name: "DeepSeek: V3", vision: false },
];

const chat = (provider: "claudeCode" | "openRouter", id: string): Chat => ({
  id: "a",
  title: "t",
  updatedAt: 0,
  model: { provider, id },
  turns: [],
});

describe("chat models", () => {
  it("labels aliases, listed models, bare ids and the default", () => {
    expect(modelLabel("claudeCode", "opus", null)).toBe("Opus");
    expect(modelLabel("claudeCode", null, "haiku")).toBe("Haiku");
    expect(modelLabel("claudeCode", null, null)).toBe("Default model");
    expect(
      modelLabel("openRouter", "deepseek/deepseek-chat", null, MODELS)
    ).toBe("DeepSeek: V3");
    expect(modelLabel("openRouter", "x/unlisted-1", null, MODELS)).toBe(
      "unlisted-1"
    );
  });

  it("reuses a chat's model only with the same provider", () => {
    expect(chatModelFor(chat("claudeCode", "opus"), "claudeCode")).toBe("opus");
    expect(chatModelFor(chat("claudeCode", "opus"), "openRouter")).toBeNull();
    expect(chatModelFor(undefined, "openRouter")).toBeNull();
  });

  it("finds models by every typed word", () => {
    expect(filterModels(MODELS, "claude sonnet").map((m) => m.id)).toEqual([
      "anthropic/claude-sonnet-4.5",
    ]);
    expect(filterModels(MODELS, "")).toHaveLength(2);
  });

  it("knows which models take pictures, and assumes yes when unknown", () => {
    expect(takesPictures("claudeCode", null, null, [])).toBe(true);
    expect(
      takesPictures("openRouter", "deepseek/deepseek-chat", null, MODELS)
    ).toBe(false);
    expect(
      takesPictures("openRouter", null, "anthropic/claude-sonnet-4.5", MODELS)
    ).toBe(true);
    expect(takesPictures("openRouter", "x/unknown", null, MODELS)).toBe(true);
  });
});
