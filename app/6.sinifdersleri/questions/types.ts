import type { ReactElement } from "react";

export type Question = {
  code: string;
  topic: string;
  passage?: string;
  prompt: string;
  figure?: ReactElement;
  answer: string;
};
