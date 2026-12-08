/** Rules that keep checkout without sign-in from being misused (BR-55, BR-56). Pure, no I/O. */

export const MAX_NAME_LENGTH = 60;
/** BR-56: cash-on-pickup orders hold stock with nothing paid. */
export const MAX_OPEN_CASH_ORDERS = 2;

// Letters of any alphabet, with spaces, apostrophes and hyphens.
const NAME_CHARS = /^[\p{L}\p{M} .'’‘`-]+$/u;
// A dot only after a single letter (an initial), and not followed by more of a word: "О.М.", "І. Коваль".
const INITIAL_DOTS = /^(?:[^.]|(?<=(?:^|[ .])\p{L})\.(?=$| |\p{L}\.|\p{Lu}\p{Ll}))*$/u;

/**
 * A name typed on the website is repeated in an email to an address nobody has proved is theirs,
 * so it must not be able to carry a link or a message of its own (BR-55).
 */
export const isPersonName = (name: string) => name.length <= MAX_NAME_LENGTH && NAME_CHARS.test(name) && INITIAL_DOTS.test(name);
