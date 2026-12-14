(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const install = $('installBtn');
  const standalone = matchMedia('(display-mode: standalone)');
  let installPrompt = null;
  let requestedUpdate = false;

  function installAvailability() {
    install.hidden = standalone.matches || navigator.standalone === true;
  }
  installAvailability();
  standalone.addEventListener?.('change', installAvailability);
  addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    installAvailability();
  });
  addEventListener('appinstalled', () => {
    installPrompt = null;
    install.hidden = true;
  });
  install.onclick = async () => {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null;
      await prompt.prompt();
    } else {
      window.WorkCraftStudio.installHelp();
    }
  };

  function connectivity() {
    $('offlineStatus').hidden = navigator.onLine;
    window.WorkCraftStudio.refreshConnection();
  }
  addEventListener('online', connectivity);
  addEventListener('offline', connectivity);
  connectivity();

  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI), {
    updateViaCache:'none'
  }).then(registration => {
    const announce = () => {
      if (!registration.waiting || !navigator.serviceWorker.controller) return;
      $('pwaUpdateMessage').textContent = '새 WorkCraft 버전을 적용할 수 있습니다.';
      $('pwaUpdate').hidden = false;
    };

    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', announce);
    });
    announce();
    $('pwaLater').onclick = () => { $('pwaUpdate').hidden = true; };
    window.WorkCraftStudio.checkUpdate = async () => {
      if (registration.waiting) announce();
      else { await registration.update(); return !registration.installing; }
    };
    $('pwaApply').onclick = () => {
      if (!registration.waiting || requestedUpdate) return;
      const reason = window.WorkCraftStudio.updateBlockReason();
      if (reason) {
        $('pwaUpdateMessage').textContent = reason;
        return;
      }
      requestedUpdate = true;
      $('pwaApply').disabled = true;
      registration.waiting.postMessage({type:'WORKCRAFT_APPLY_UPDATE'});
    };
    navigator.serviceWorker.addEventListener('message', event => {
      if (!requestedUpdate || event.data?.type !== 'WORKCRAFT_UPDATE_OTHER_WINDOWS') return;
      requestedUpdate = false;
      $('pwaApply').disabled = false;
      $('pwaUpdateMessage').textContent = '다른 WorkCraft 창을 닫은 뒤 업데이트하세요.';
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (requestedUpdate && !window.WorkCraftStudio.updateBlockReason()) location.reload();
      else if (requestedUpdate) {
        requestedUpdate = false;
        $('pwaApply').disabled = true;
        $('pwaUpdateMessage').textContent = '새 버전이 준비됐습니다. 작업을 정리한 뒤 다시 열어 적용하세요.';
      }
    });
  }).catch(() => {
    install.title = '오프라인 리소스 준비가 완료되지 않았습니다. 온라인 상태에서 다시 열어 주세요.';
  });
})();
