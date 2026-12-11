import { t } from "src/lang/translate";

/**
 * What an editor opened from review rejects with when it is closed without saving: the text editor and the picture
 * editors alike. Callers tell a cancel from a failure by this type, never by the message, which is translated.
 */
export class EditCancelled extends Error {
    constructor() {
        super(t("NO_INPUT"));
        this.name = "EditCancelled";
    }
}
