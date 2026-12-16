/**
 * A recorded phrase as it reads inside quotation marks in running text:
 * without the sentence's own closing punctuation ("jag behöver tvätta
 * lite." → "jag behöver tvätta lite"). The suggestion dialog's question
 * ends in its own question mark, and a list of phrases needs none.
 */
export function quotedPhrase(text: string): string {
    return text.trim().replace(/[.!?…]+$/u, "");
}
