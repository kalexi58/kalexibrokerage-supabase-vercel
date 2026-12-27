const SOUND_PREFERENCE_KEY = "kalexi-notification-sound-enabled";

export function isNotificationSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(SOUND_PREFERENCE_KEY) === "true";
  } catch (error) {
    console.warn("[notifications] Sound preference is unavailable.", error);
    return false;
  }
}

export function enableNotificationSound(): void {
  rememberNotificationSoundPreference();
  playNotificationSound();
}

export function rememberNotificationSoundPreference(): void {
  try {
    window.localStorage.setItem(SOUND_PREFERENCE_KEY, "true");
  } catch (error) {
    console.warn("[notifications] Could not save the sound preference.", error);
  }
}
export function disableNotificationSound(): void {
  try {
    window.localStorage.setItem(SOUND_PREFERENCE_KEY, "false");
  } catch (error) {
    console.warn("[notifications] Could not save the sound preference.", error);
  }
}

export function playNotificationSound(): void {
  if (!isNotificationSoundEnabled()) return;

  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const context = new AudioContextClass();
    const notes = [
      { frequency: 784, start: 0, duration: 0.14 },
      { frequency: 988, start: 0.13, duration: 0.22 },
    ];
    for (const note of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const startAt = context.currentTime + note.start;
      oscillator.type = "sine";
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.065, startAt + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + note.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + note.duration + 0.02);
    }
    window.setTimeout(() => void context.close(), 650);
  } catch (error) {
    console.warn("[notifications] The browser could not play the notification sound.", error);
  }
}
