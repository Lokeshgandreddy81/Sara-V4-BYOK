import { RotateCcw } from "lucide-react";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { canUseModel, ConnectModel } from "../../customize/publicApi";
import type { AiModelId } from "./chatTypes";

/** Below a question that never got its answer: the way to get one now. */
export function UnansweredQuestion({
  model,
  isKeyMissing,
  onAnswer,
  onOpenProviders,
}: {
  /** The model that is chosen for the chat. */
  model: AiModelId;
  /** The server just said so, whatever the app believes. */
  isKeyMissing: boolean;
  onAnswer: (model: AiModelId) => void;
  onOpenProviders: () => void;
}) {
  const userId = useChatAuth().user?.uid ?? null;
  if (isKeyMissing || !canUseModel(model, userId)) {
    return (
      <ConnectModel
        onOpenProviders={onOpenProviders}
        question={{ modelId: model, onAnswerWith: (id) => onAnswer(id as AiModelId) }}
      />
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-neutral-500">
      <span>This question has no answer yet.</span>
      <button
        type="button"
        onClick={() => onAnswer(model)}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-neutral-200 bg-transparent px-3 font-medium text-neutral-800 transition-colors hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
      >
        <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
        Get the answer
      </button>
    </div>
  );
}
