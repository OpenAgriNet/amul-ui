// AMUL-127: how the farmer entered a question, sent on the chat request as
// input_method and recorded on the turn (amul.input_method, amul-telemetry turn.v1).
// speech_to_text also covers a transcription edited before it was sent.
export type InputMethod = "typed" | "speech_to_text" | "home_question" | "faq" | "suggestion";
