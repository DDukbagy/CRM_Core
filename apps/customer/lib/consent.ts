// 동의 상태 공유: 동의 화면이 끝나면 앱 루트에 알려 본 화면으로 넘어가게 한다
type Listener = () => void;
const listeners = new Set<Listener>();

export function onConsentDone(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function markConsentDone(): void {
  listeners.forEach(l => l());
}
