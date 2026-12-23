/** stands in for node:util in the version without a server: a browser's console takes the text as it is */
export function styleText(_format: string | string[], text: string): string {
    return text;
}
