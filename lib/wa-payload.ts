/**
 * Builds WhatsApp Cloud API template payloads. Pure functions, so they can be unit tested
 * without Meta. The template text and parameter order are set in Meta Business Manager;
 * see README "WhatsApp templates".
 */

export interface WaTemplate {
  name: string; // approved template name
  lang: string; // approved language code: en, fr, ar
  params: string[]; // body parameters, in the order the template expects
  copyCode?: string; // authentication templates only: the code for the copy-code button
}

export interface WaButton {
  id: string; // becomes the payload the webhook receives, e.g. CONFIRM:<id>
  title: string;
}

/** WhatsApp rejects newlines, tabs and long runs of spaces inside a body parameter. */
export function cleanParam(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 1024);
}

export function templatePayload(t: WaTemplate, buttons: WaButton[] = []) {
  const components: Record<string, unknown>[] = [];
  if (t.params.length > 0) {
    components.push({ type: 'body', parameters: t.params.map((text) => ({ type: 'text', text: cleanParam(text) })) });
  }
  if (t.copyCode) {
    components.push({
      type: 'button', sub_type: 'url', index: '0',
      parameters: [{ type: 'text', text: cleanParam(t.copyCode) }],
    });
  }
  buttons.slice(0, 3).forEach((b, i) => {
    components.push({
      type: 'button', sub_type: 'quick_reply', index: String(i),
      parameters: [{ type: 'payload', payload: cleanParam(b.id).slice(0, 256) }],
    });
  });
  return { name: t.name, language: { code: t.lang }, components };
}
