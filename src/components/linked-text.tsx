import { Fragment } from "react";

/** A web address, without the punctuation or Markdown marks that follow it in a sentence. */
const LINK = /(https?:\/\/[^\s<>"')\]*]*[^\s<>"')\]*.,;:!?])/;

/** Plain text where every web address is a link. Nothing else in the text is treated as HTML. */
export function LinkedText({ text }: { text: string }) {
  return text.split(LINK).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}
