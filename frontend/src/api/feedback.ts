import { api } from "./client";

export type FeedbackStatus = "open" | "resolved";

export interface FeedbackCreated {
  id: string;
  status: FeedbackStatus;
  category: string | null;
  subject: string;
  created_at: string;
}

export async function submitFeedback(body: {
  category?: string | null;
  subject: string;
  text: string;
}): Promise<FeedbackCreated> {
  const r = await api.post<FeedbackCreated>("/feedback", {
    category: body.category?.trim() || null,
    subject: body.subject.trim(),
    body: body.text.trim(),
  });
  return r.data;
}
