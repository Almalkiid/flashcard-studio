/** A hint with an unescaped `^` or `_`, or a command such as `\frac`, is TeX; anything else is plain text. */
export const isTexHint = (hint: string): boolean => /(^|[^\\])(\\\\)*[_^]|\\[A-Za-z]/.test(hint);

/**
 * The body cut at its own `&` and `\\` (with any `[length]` after it): marks at brace depth 0 and
 * outside a nested `\begin…\end`. Odd entries are the marks; issue #50.
 */
export function splitAtAlignment(body: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let envs = 0;
    let from = 0;
    for (let i = 0; i < body.length; i++) {
        const char = body[i];
        if (char === "{") depth++;
        else if (char === "}") depth--;
        else if (char === "\\") {
            const name = /^\\(begin|end)(?![A-Za-z])/.exec(body.slice(i));
            if (name) envs += name[1] === "begin" ? 1 : -1;
            if (body[i + 1] !== "\\" || depth !== 0 || envs !== 0) {
                i++;
                continue;
            }
            const spacing = /^\\\\\s*\[[^\]]*\]/.exec(body.slice(i));
            const end = i + (spacing ? spacing[0].length : 2);
            parts.push(body.slice(from, i), body.slice(i, end));
            from = end;
            i = end - 1;
        } else if (char === "&" && depth === 0 && envs === 0) {
            parts.push(body.slice(from, i), "&");
            from = i + 1;
        }
    }
    parts.push(body.slice(from));
    return parts;
}
