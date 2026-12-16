export function trimString({ value }: { value: unknown }) {
    return typeof value === 'string' ? value.trim() : value;
}

export function trimToUndefined({ value }: { value: unknown }) {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
}

export function parseOptionalBoolean({ value }: { value: unknown }) {
    if (value === undefined || value === null || value === '') return undefined;
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
}

export function parseOptionalStringArray({ value }: { value: unknown }) {
    if (value === undefined || value === null || value === '') return undefined;
    const rawItems = Array.isArray(value)
        ? value
        : typeof value === 'string'
          ? value.split(',')
          : [value];
    const normalized = rawItems
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);
    return normalized.length > 0 ? normalized : undefined;
}
