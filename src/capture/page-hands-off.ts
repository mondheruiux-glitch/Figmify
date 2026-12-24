/**
 * Init script of every page lmcap opens. Once `window.__lmcapHandsOff` is set (before lmcap's first click on
 * the document), the page can still receive on its sockets but sends nothing: no WebSocket message and no
 * beacon. Runs in the page: self-contained.
 */
export function installHandsOff(): void {
  const w = window as unknown as { __lmcapHandsOff?: boolean };
  if (typeof WebSocket === 'function') {
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (this: WebSocket, data) {
      if (!w.__lmcapHandsOff) send.call(this, data);
    };
  }
  if (typeof navigator.sendBeacon === 'function') {
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => (w.__lmcapHandsOff ? true : beacon(url, data));
  }
}
