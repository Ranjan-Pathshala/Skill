/**
 * Zero-dependency DOM selector helper for the active audio dictation element.
 * Extracted to break the circular import between mediaAndDictation and weakVaultAndPlanner.
 */

export function getActiveDictationAudioElement(): HTMLAudioElement | null {
  return (
    (document.getElementById('stenoshala-dictation-audio') as HTMLAudioElement | null)
    || (document.getElementById('dictation-audio') as HTMLAudioElement | null)
    || (document.querySelector('#active-test-modal audio') as HTMLAudioElement | null)
    || (document.querySelector('#view-audio audio') as HTMLAudioElement | null)
    || (document.querySelector('#view-audiodictation audio') as HTMLAudioElement | null)
  );
}
