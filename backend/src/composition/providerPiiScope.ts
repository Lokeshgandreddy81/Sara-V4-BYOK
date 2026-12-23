import type { NextFunction, Request, Response } from "express";
import {
  accountPiiRedaction,
  createProviderPiiVault,
} from "../platform/privacy/accountPiiRedaction.js";
import {
  isPiiRedactionHeaderDisabled,
  isPiiRedactionHeaderEnabled,
  PII_REDACTION_HEADER,
  PII_SETTING_UNAVAILABLE,
  requestCarriesImages,
  runWithProviderPiiVault,
  UNREDACTED_IMAGES_CONSENT_HEADER,
  UNREDACTED_IMAGES_CONSENT_REQUIRED,
} from "../platform/privacy/providerPiiBoundary.js";

/**
 * With "Redact PII before provider" on, runs the whole request inside a provider PII vault: every
 * model call it makes (chat, chapter chat, document indexing, embeddings) is tokenized on the way
 * out and restored on the way back. The setting is the account's, read for every request; the
 * browser's header also turns it on. If the setting can't be read, the browser's copy decides; with
 * no copy, text is redacted anyway and requests with images are held back. Requests with images need the user's consent, because
 * images are sent as-is.
 */
export async function providerPiiScope(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const userId = req.principal?.uid;
  const header = req.get(PII_REDACTION_HEADER);
  let setting = isPiiRedactionHeaderEnabled(header)
    ? "on"
    : userId
      ? await accountPiiRedaction(userId)
      : "off";
  // The account setting can't be read: the device's copy, kept in step with the account at
  // sign-in and on every return to the tab, is the best evidence left of what the user chose.
  if (setting === "unknown" && isPiiRedactionHeaderDisabled(header)) setting = "off";
  if (setting === "off") {
    next();
    return;
  }
  const allowUnredactedImages = isPiiRedactionHeaderEnabled(
    req.get(UNREDACTED_IMAGES_CONSENT_HEADER)
  );
  // Checked up front for images the client sends; images Sara makes itself (scanned PDF pages)
  // are caught where the provider request is built, in fetchProvider.
  if (requestCarriesImages(req.body) && !allowUnredactedImages) {
    if (setting === "unknown") {
      res.status(503).json({
        error: "Couldn't check your privacy settings, so nothing was sent. Try again in a moment.",
        code: PII_SETTING_UNAVAILABLE,
        requestId: req.id,
      });
      return;
    }
    res.status(409).json({
      error: "Not sent: PII redaction is on, and images can't be redacted.",
      code: UNREDACTED_IMAGES_CONSENT_REQUIRED,
      // Nothing was processed, so the same request can be sent again with consent.
      resendable: true,
      requestId: req.id,
    });
    return;
  }
  runWithProviderPiiVault(createProviderPiiVault(userId), next, { allowUnredactedImages });
}
