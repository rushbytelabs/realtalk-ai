export type Status = "idle" | "listening" | "thinking" | "speaking" | "interrupted" | "error";

export type Mood = "neutral" | "happy" | "sad" | "surprised" | "thoughtful" | "concerned" | "excited";

export type MessageStatus = "streaming" | "done" | "interrupted" | "error";

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  createdAt: number;
}

export interface ConversationSummary {
  id: string;
  title: string;
  pinned?: boolean;
  updatedAt: string;
  /** Last message snippet, for the History tab. */
  preview?: string;
}

export interface MemoryItem {
  id: string;
  content: string;
  createdAt: string;
}

export interface StageTimer {
  id: string;
  label: string;
  endsAt: number;
}

export interface WordTiming {
  text: string;
  /** seconds from the start of the clip */
  start: number;
  end: number;
}

export interface ChatTurn {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ServerStatus {
  llm: string | null;
  stt: boolean;
  tts: { edge: boolean; openai: boolean; elevenlabs: boolean };
}
