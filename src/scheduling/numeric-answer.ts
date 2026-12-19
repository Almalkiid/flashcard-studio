/**
 * Opt in on a short answer with "@num 9.81 ± 0.02 m/s²". The tolerance is absolute,
 * in the stated unit. No expressions are evaluated. Exact integer ratios keep both
 * decimal endpoints inclusive and avoid accepting a near miss through rounding.
 */
export const MAX_TYPED_ANSWER_LENGTH = 120;

interface Quantity {
    numerator: bigint;
    denominator: bigint;
}

type Unit = readonly [dimension: string, multiplier: number, divisor?: number];

// Unit symbols are case-sensitive. Only these explicit conversions are supported.
const units = new Map<string, Unit>([
    ["", ["number", 1]],
    ["%", ["percent", 1]],
    ["mm", ["length", 1, 1000]],
    ["cm", ["length", 1, 100]],
    ["m", ["length", 1]],
    ["km", ["length", 1000]],
    ["mg", ["mass", 1, 1000000]],
    ["g", ["mass", 1, 1000]],
    ["kg", ["mass", 1]],
    ["ms", ["time", 1, 1000]],
    ["s", ["time", 1]],
    ["min", ["time", 60]],
    ["h", ["time", 3600]],
    ["m/s", ["speed", 1]],
    ["km/h", ["speed", 5, 18]],
    ["m/s²", ["acceleration", 1]],
    ["m/s^2", ["acceleration", 1]],
    ["cm/s²", ["acceleration", 1, 100]],
    ["cm/s^2", ["acceleration", 1, 100]],
    ["mL", ["volume", 1, 1000]],
    ["L", ["volume", 1]],
    ["N", ["force", 1]],
    ["kN", ["force", 1000]],
    ["J", ["energy", 1]],
    ["kJ", ["energy", 1000]],
    ["W", ["power", 1]],
    ["kW", ["power", 1000]],
    ["Pa", ["pressure", 1]],
    ["kPa", ["pressure", 1000]],
    ["Hz", ["frequency", 1]],
    ["kHz", ["frequency", 1000]],
    ["V", ["voltage", 1]],
    ["mV", ["voltage", 1, 1000]],
    ["A", ["current", 1]],
    ["mA", ["current", 1, 1000]],
]);

const VALUE = /^([+\-−]?)(\d+(?:\.\d*)?|\.\d+)(?:[eE]([+\-−]?\d+)|\/(\d+))?/;
const ZERO = BigInt(0);
const ONE = BigInt(1);

function readValue(text: string): { value: Quantity; rest: string } | null {
    const hit = VALUE.exec(text);
    if (!hit) return null;
    const [, sign, decimal, exp, divisor] = hit;
    const exponent = Number(exp?.replace("−", "-") ?? "0");
    if (Math.abs(exponent) > 100) return null;
    const places = (decimal.split(".")[1]?.length ?? 0) - exponent;
    const scale = BigInt("1" + "0".repeat(Math.abs(places)));
    const digits = BigInt(decimal.replace(".", ""));
    const denominator = BigInt(divisor ?? "1") * (places > 0 ? scale : ONE);
    if (denominator === ZERO) return null;
    return {
        value: {
            numerator:
                (sign === "-" || sign === "−" ? -digits : digits) * (places < 0 ? scale : ONE),
            denominator,
        },
        rest: text.slice(hit[0].length).trim(),
    };
}

function convert(value: Quantity, unit: Unit): Quantity {
    return {
        numerator: value.numerator * BigInt(unit[1]),
        denominator: value.denominator * BigInt(unit[2] ?? 1),
    };
}

export function isNumericAnswer(target: string): boolean {
    return /^@num(?:\s|$)/.test(target);
}

/** Returns null for an invalid target, so the card can be self-marked. */
export function numericTarget(
    target: string,
): { display: string; accepts: (typed: string) => boolean } | null {
    if (target.length > MAX_TYPED_ANSWER_LENGTH || !isNumericAnswer(target)) return null;
    const display = target.slice(4).trim();
    const expected = readValue(display);
    if (!expected) return null;
    const toleranceMarker = /^(?:±|\+\/-)\s*/.exec(expected.rest);
    const tolerance = toleranceMarker
        ? readValue(expected.rest.slice(toleranceMarker[0].length))
        : { value: { numerator: ZERO, denominator: ONE }, rest: expected.rest };
    if (!tolerance || tolerance.value.numerator < ZERO) return null;
    const unit = units.get(tolerance.rest);
    if (!unit) return null;
    const goal = convert(expected.value, unit);
    const allowed = convert(tolerance.value, unit);

    return {
        display,
        accepts(typed) {
            if (typed.length > MAX_TYPED_ANSWER_LENGTH) return false;
            const answer = readValue(typed.trim());
            if (!answer) return false;
            const from = units.get(answer.rest);
            if (!from || from[0] !== unit[0]) return false;
            const actual = convert(answer.value, from);
            const delta = actual.numerator * goal.denominator - goal.numerator * actual.denominator;
            const distance = delta < ZERO ? -delta : delta;
            return (
                distance * allowed.denominator <=
                allowed.numerator * actual.denominator * goal.denominator
            );
        },
    };
}
