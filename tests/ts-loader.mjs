import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.')) throw error;
    const typescriptUrl = new URL(`${specifier}.ts`, context.parentURL);
    try {
      await access(fileURLToPath(typescriptUrl));
      return nextResolve(typescriptUrl.href, context);
    } catch {
      throw error;
    }
  }
}
