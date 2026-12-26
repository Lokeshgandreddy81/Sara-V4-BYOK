import { useState } from "react";
import { getModelMeta } from "@charan-interiors/contracts";
import { useChatAuth } from "../../../app/auth/useChatAuth";
import { accountProvidersAreKnown, getKeyForModel, useProviderKeys } from "../services/keyStore";
import { returnHereAfterSignIn, startProviderOAuth } from "../services/providerOAuth";
import { canUseModel, useStartingModel } from "../services/startingModel";

const PRIMARY =
  "inline-flex h-9 cursor-pointer items-center rounded-full border-0 bg-neutral-900 px-4 text-[13px] font-medium text-white transition-colors hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60";
const SECONDARY =
  "inline-flex h-9 cursor-pointer items-center rounded-full border border-neutral-200 bg-transparent px-4 text-[13px] font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400";

interface ConnectModelProps {
  onOpenProviders: () => void;
  /** Below a question that needs an answer: the model it was meant for, and how to use another. */
  question?: { modelId: string; onAnswerWith: (modelId: string) => void };
}

/** What to do when there is no key for a model yet. Always offers the shortest way that works. */
export function ConnectModel({ onOpenProviders, question }: ConnectModelProps) {
  const { user, signIn } = useChatAuth();
  const startingModel = useStartingModel();
  const [isOpening, setIsOpening] = useState(false);
  const [error, setError] = useState("");
  const userId = user?.uid ?? null;

  const connectOpenRouter = async () => {
    if (!userId) return;
    setIsOpening(true);
    setError("");
    try {
      const signInPage = await startProviderOAuth(userId, "openrouter");
      returnHereAfterSignIn();
      window.location.assign(signInPage);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't open the sign-in page.");
      setIsOpening(false);
    }
  };

  const openRouterButton = (style: string) => (
    <button type="button" className={style} disabled={isOpening} onClick={connectOpenRouter}>
      {isOpening ? "Opening OpenRouter…" : "Connect OpenRouter for free"}
    </button>
  );
  const otherKeyButton = (label: string) => (
    <button type="button" className={SECONDARY} onClick={onOpenProviders}>
      {label}
    </button>
  );

  let title = question ? "Connect a model to get the answer" : "Connect a model to start";
  let text =
    "Sara runs on your own AI account, so you choose the model and what it costs. OpenRouter has free models and only takes a sign-in.";
  let actions = (
    <>
      {openRouterButton(PRIMARY)}
      {otherKeyButton("Use another provider")}
    </>
  );
  if (!user) {
    title = "Sign in to connect a model";
    text = "Sara runs on your own AI account and keeps your key encrypted.";
    actions = (
      <button type="button" className={PRIMARY} onClick={() => void signIn()}>
        Sign in
      </button>
    );
  } else if (question && canUseModel(startingModel, userId) && startingModel !== question.modelId) {
    const { provider, providerName, modelName } = getKeyForModel(question.modelId, userId);
    const isOnOpenRouter = getModelMeta(question.modelId).isFree || provider === "openrouter";
    title = `${modelName} isn't connected`;
    text = `It needs your ${isOnOpenRouter ? "OpenRouter" : providerName} account. You can also get this answer from a model you already use.`;
    actions = (
      <>
        <button
          type="button"
          className={PRIMARY}
          onClick={() => question.onAnswerWith(startingModel)}
        >
          Answer with {getKeyForModel(startingModel, userId).modelName}
        </button>
        {isOnOpenRouter ? openRouterButton(SECONDARY) : otherKeyButton(`Connect ${providerName}`)}
      </>
    );
  }

  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-neutral-200 bg-[var(--surface-base,#ffffff)] p-4 text-left"
    >
      <h2 className="m-0 font-serif text-[18px] font-normal leading-snug tracking-tight text-neutral-900">
        {title}
      </h2>
      <p className="mb-0 mt-1 text-[13px] leading-relaxed text-neutral-600">{text}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>
      {error && (
        <p role="alert" className="mb-0 mt-2 text-[12px] text-rose-700">
          {error}
        </p>
      )}
    </section>
  );
}

/** On an empty chat, for someone who can't use any model yet. */
export function ConnectFirstModel({ onOpenProviders }: { onOpenProviders: () => void }) {
  const { user, loading } = useChatAuth();
  const { connectedCount } = useProviderKeys();
  if (loading || (user && (connectedCount > 0 || !accountProvidersAreKnown(user.uid)))) return null;
  return <ConnectModel onOpenProviders={onOpenProviders} />;
}
