import { createContext, type RefObject } from "react";

// The pinned reader can add text to the visible draft, even across a
// portal. Only a reply inside the same thread can link a source message.
export type ComposerHandle = {
  quote: (line: string, messageId: string) => void;
  reuse: (text: string) => void;
};

export const ActiveComposer = createContext<RefObject<ComposerHandle | null> | null>(null);
