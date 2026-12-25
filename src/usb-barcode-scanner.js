'use strict';

/*
 * USB barcode scanners in keyboard-wedge mode behave like a keyboard:
 * they type into the focused input and finish with Enter. This avoids
 * WebUSB/WebHID dependencies that are unavailable on legacy Windows 7.
 */
(function installArzanPooshUsbScanner(){
  const BUTTON_SELECTOR = 'button[onclick*="startFieldBarcodeScan"]';
  const BUTTON_TEXT = '⌨ بارکدخوان سیمی';

  function getTargetId(button){
    const source = button && (button.getAttribute('onclick') || '');
    const match = source.match(/startFieldBarcodeScan\s*\(\s*['"]([^'"]+)['"]\s*\)/);
    return match ? match[1] : '';
  }

  function installButtons(root){
    const scope = root && root.querySelectorAll ? root : document;
    const buttons = [];
    if(scope.matches && scope.matches(BUTTON_SELECTOR)) buttons.push(scope);
    buttons.push(...scope.querySelectorAll(BUTTON_SELECTOR));
    buttons.forEach(cameraButton => {
      const targetId = getTargetId(cameraButton);
      if(!targetId) return;
      const parent = cameraButton.parentElement;
      if(!parent) return;
      if(Array.from(parent.querySelectorAll('[data-usb-barcode-for]')).some(x => x.dataset.usbBarcodeFor === targetId)) return;
      const usbButton = document.createElement('button');
      usbButton.type = 'button';
      usbButton.className = cameraButton.className || 'action gray';
      usbButton.classList.add('arzan-usb-barcode-button');
      usbButton.textContent = BUTTON_TEXT;
      usbButton.title = 'برای اسکنر USB سیمی با حالت صفحه‌کلید؛ ابتدا این دکمه را بزن';
      usbButton.setAttribute('aria-label', BUTTON_TEXT);
      usbButton.dataset.usbBarcodeFor = targetId;
      usbButton.addEventListener('click', () => activateTarget(targetId, usbButton));
      cameraButton.insertAdjacentElement('afterend', usbButton);
    });
  }

  function activateTarget(targetId, button){
    const input = document.getElementById(targetId);
    if(!input || !('value' in input)){
      window.alert('فیلد مقصد بارکد پیدا نشد؛ صفحه را تازه‌سازی کن و دوباره امتحان کن.');
      return;
    }
    document.querySelectorAll('[data-arzan-usb-barcode-active="1"]').forEach(el => {
      el.removeAttribute('data-arzan-usb-barcode-active');
    });
    document.querySelectorAll('.arzan-usb-barcode-button').forEach(el => {
      el.textContent = BUTTON_TEXT;
      el.classList.remove('usb-ready');
    });
    input.dataset.arzanUsbBarcodeMode = '1';
    input.setAttribute('autocomplete','off');
    input.setAttribute('data-arzan-usb-barcode-active','1');
    window.__arzanUsbScanTarget = targetId;
    if(typeof fieldBarcodeTarget !== 'undefined') fieldBarcodeTarget = targetId;
    button.dataset.arzanUsbBarcodeActive = '1';
    button.textContent = '⌨ آماده اسکن';
    button.classList.add('usb-ready');
    input.focus();
    if(typeof input.select === 'function') input.select();
  }

  document.addEventListener('keydown', event => {
    if(event.key !== 'Enter') return;
    const input = event.target;
    if(!input || !input.dataset || input.dataset.arzanUsbBarcodeMode !== '1') return;
    const value = String(input.value || '').trim();
    if(!value) return;
    event.preventDefault();
    event.stopPropagation();
    if(typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
    const targetId = input.id;
    input.dataset.arzanUsbBarcodeMode = '0';
    input.removeAttribute('data-arzan-usb-barcode-active');
    document.querySelectorAll('.arzan-usb-barcode-button').forEach(button => {
      if(button.dataset.usbBarcodeFor === targetId){
        button.textContent = BUTTON_TEXT;
        button.classList.remove('usb-ready');
        button.removeAttribute('data-arzan-usb-barcode-active');
      }
    });
    try{
      window.__arzanUsbScanActive = true;
      if(typeof fieldBarcodeTarget !== 'undefined') fieldBarcodeTarget = targetId;
      if(typeof handleFieldBarcodeValue === 'function') handleFieldBarcodeValue(value);
      else {
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
      }
    }catch(error){
      console.error('ArzanPoosh USB barcode scan failed:',error);
      window.alert('خواندن بارکد از بارکدخوان سیمی ناموفق بود: '+(error && error.message ? error.message : 'خطای نامشخص'));
    }finally{
      window.__arzanUsbScanActive = false;
      window.__arzanUsbScanTarget = '';
    }
  }, true);

  function start(){
    installButtons(document);
    if(typeof MutationObserver !== 'undefined' && document.body){
      const observer = new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(node => {
          if(node && node.nodeType === 1) installButtons(node);
        }));
      });
      observer.observe(document.body,{childList:true,subtree:true});
    }
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
