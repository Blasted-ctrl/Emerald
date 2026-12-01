import type { ImperativeRouter } from 'expo-router';

/**
 * Closes a modal route. When the modal was opened directly (deep link,
 * notification, browser reload) there is nothing to go back to, so it
 * replaces itself with Overview instead of failing.
 */
export function closeModal(router: ImperativeRouter, fallback: '/' | `/${string}` = '/'): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
}
