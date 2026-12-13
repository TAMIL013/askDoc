import { Router } from "express";
import { answerQuestion, UpstreamError } from "../chat/answer";

export const chatRouter = Router();

const MAX_QUESTION_LENGTH = 1000;

chatRouter.post("/", async (req, res) => {
  const userId = req.userId;

  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question) {
    return res.status(400).json({ code: "NO_QUESTION", message: 'Send JSON like { "question": "..." }.' });
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return res
      .status(400)
      .json({ code: "QUESTION_TOO_LONG", message: `Questions can be up to ${MAX_QUESTION_LENGTH} characters.` });
  }

  try {
    res.json(await answerQuestion(userId, question));
  } catch (err) {
    if (err instanceof UpstreamError) {
      console.error(`[chat] ${err.message}`);
      return res.status(502).json({ code: "UPSTREAM_ERROR", message: err.message });
    }
    throw err;
  }
});
