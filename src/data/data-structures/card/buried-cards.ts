import type { Card } from "src/data/data-structures/card/flashcard";
import type { Question } from "src/data/data-structures/card/question";
import { StudioSettings } from "src/data/settings-model";
import type { PluginData } from "src/data/stored-data";
import type { PluginDataManager } from "src/data/stored-data";
import { formatDate, globalDateProvider } from "src/utils/clock";

/** The questions whose other cards are put off to another day. */
export interface IBuriedCards {
    clear(): void;
    add(question: Question, repeatId?: string): void;
    includes(question: Question, card?: Card): boolean;
    remove(question: Question): void;
    write(): Promise<void>;
}

/** The buried siblings, as the hashes of their question texts; `list` is the array that is kept in the plugin data. */
export class BuriedCards implements IBuriedCards {
    // Keep the date paired with this list when a review outlives the study day.
    private dayState?: Pick<PluginData, "buryDate">;

    constructor(
        private readonly pluginDataManager: PluginDataManager | null,
        _settings: StudioSettings,
        readonly list: string[],
    ) {}

    clear(): void {
        this.list.length = 0;
    }

    // Existing entries are plain hashes. A Smart study repeat appends the one card ID
    // allowed back when due, so reopening the vault still hides its siblings.
    private indexOf(question: Question): number {
        const { textHash } = question.questionText;
        const prefix = textHash + ":";
        return this.list.findIndex(
            (key) => key === textHash || (typeof key === "string" && key.startsWith(prefix)),
        );
    }

    add(question: Question, repeatId?: string): void {
        // The caller saves the updated date and the new burial together.
        this.rollOver(this.pluginDataManager?.pluginData ?? this.dayState);
        const { textHash } = question.questionText;
        const at = this.indexOf(question);
        if (at === -1) this.list.push(repeatId ? textHash + ":" + repeatId : textHash);
        else if (!repeatId) this.list[at] = textHash;
    }

    includes(question: Question, card?: Card): boolean {
        const at = this.indexOf(question);
        if (at === -1) return false;
        // A previous day's entry must not block a new burial or count towards its undo.
        const data = this.pluginDataManager?.pluginData ?? this.dayState;
        if (data && data.buryDate !== formatDate(globalDateProvider.today.valueOf())) return false;
        if (
            card?.meta.id &&
            this.list[at] === question.questionText.textHash + ":" + card.meta.id
        ) {
            return !(card.isDue && card.scheduleInfo.interval < 1);
        }
        return true;
    }

    remove(question: Question): void {
        const at = this.indexOf(question);
        if (at !== -1) this.list.splice(at, 1);
    }

    /** Saves the plugin data; there is nothing to save when the list is not tied to a plugin (in tests). */
    async write(): Promise<void> {
        if (this.pluginDataManager) await this.pluginDataManager.savePluginData();
    }

    /**
     * Clears the list when the study day has changed since it was last cleared, so a question is put off for one day
     * only. Call it after the day boundary is set.
     */
    async clearIfNewDay(data: PluginData): Promise<void> {
        this.dayState = data;
        if (this.rollOver(data)) await this.write();
    }

    private rollOver(data?: Pick<PluginData, "buryDate">): boolean {
        if (!data) return false;
        const studyDay = formatDate(globalDateProvider.today.valueOf());
        if (studyDay === data.buryDate) return false;
        data.buryDate = studyDay;
        this.clear();
        return true;
    }
}
