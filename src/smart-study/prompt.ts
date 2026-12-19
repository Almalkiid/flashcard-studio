import { cyrb53 } from "src/utils/hash";

export function cleanPrompt(text: string): string {
    return text.trim().replace(/\r\n?/g, "\n").normalize("NFC");
}

// Test Prep v1 has one correct option and no separate lead. Keep both distinctions for
// local exams. Only an in-memory identifier crosses the question bank reader boundary.
export function choiceKey(
    front: string,
    options: string[],
    lead = "",
    multiSelect = false,
): string {
    const key = JSON.stringify([
        cleanPrompt(front),
        cleanPrompt(lead),
        multiSelect,
        options.map(cleanPrompt).sort(),
    ]);
    return "choice/" + cyrb53(key) + "/" + cyrb53(key, 1);
}
