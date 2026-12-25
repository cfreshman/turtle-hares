'use strict';
const $=id=>document.getElementById(id);
// Exact SVG paths from @phosphor-icons/core 2.1.1, regular weight. See vendor/phosphor-LICENSE.txt.
const shapes={
  "cube": "M223.68,66.15,135.68,18h0a15.88,15.88,0,0,0-15.36,0l-88,48.17a16,16,0,0,0-8.32,14v95.64a16,16,0,0,0,8.32,14l88,48.17a15.88,15.88,0,0,0,15.36,0l88-48.17a16,16,0,0,0,8.32-14V80.18A16,16,0,0,0,223.68,66.15ZM128,32h0l80.34,44L128,120,47.66,76ZM40,90l80,43.78v85.79L40,175.82Zm96,129.57V133.82L216,90v85.78Z",
  "enter": "M232,56A104.11,104.11,0,0,1,128,160H51.31l34.35,34.34a8,8,0,0,1-11.32,11.32l-48-48a8,8,0,0,1,0-11.32l48-48a8,8,0,0,1,11.32,11.32L51.31,144H128a88.1,88.1,0,0,0,88-88,8,8,0,0,1,16,0Z",
  "terminal": "M117.31,134l-72,64a8,8,0,1,1-10.63-12L100,128,34.69,70A8,8,0,1,1,45.32,58l72,64a8,8,0,0,1,0,12ZM216,184H120a8,8,0,0,0,0,16h96a8,8,0,0,0,0-16Z",
  "keyboard": "M224,48H32A16,16,0,0,0,16,64V192a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V64A16,16,0,0,0,224,48Zm0,144H32V64H224V192Zm-16-64a8,8,0,0,1-8,8H56a8,8,0,0,1,0-16H200A8,8,0,0,1,208,128Zm0-32a8,8,0,0,1-8,8H56a8,8,0,0,1,0-16H200A8,8,0,0,1,208,96ZM72,160a8,8,0,0,1-8,8H56a8,8,0,0,1,0-16h8A8,8,0,0,1,72,160Zm96,0a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,160Zm40,0a8,8,0,0,1-8,8h-8a8,8,0,0,1,0-16h8A8,8,0,0,1,208,160Z",
  "diagonal": "M200,64V168a8,8,0,0,1-16,0V83.31L69.66,197.66a8,8,0,0,1-11.32-11.32L172.69,72H88a8,8,0,0,1,0-16H192A8,8,0,0,1,200,64Z",
  "globe": "M128,24h0A104,104,0,1,0,232,128,104.12,104.12,0,0,0,128,24Zm88,104a87.61,87.61,0,0,1-3.33,24H174.16a157.44,157.44,0,0,0,0-48h38.51A87.61,87.61,0,0,1,216,128ZM102,168H154a115.11,115.11,0,0,1-26,45A115.27,115.27,0,0,1,102,168Zm-3.9-16a140.84,140.84,0,0,1,0-48h59.88a140.84,140.84,0,0,1,0,48ZM40,128a87.61,87.61,0,0,1,3.33-24H81.84a157.44,157.44,0,0,0,0,48H43.33A87.61,87.61,0,0,1,40,128ZM154,88H102a115.11,115.11,0,0,1,26-45A115.27,115.27,0,0,1,154,88Zm52.33,0H170.71a135.28,135.28,0,0,0-22.3-45.6A88.29,88.29,0,0,1,206.37,88ZM107.59,42.4A135.28,135.28,0,0,0,85.29,88H49.63A88.29,88.29,0,0,1,107.59,42.4ZM49.63,168H85.29a135.28,135.28,0,0,0,22.3,45.6A88.29,88.29,0,0,1,49.63,168Zm98.78,45.6a135.28,135.28,0,0,0,22.3-45.6h35.66A88.29,88.29,0,0,1,148.41,213.6Z",
  "phone": "M176,16H80A24,24,0,0,0,56,40V216a24,24,0,0,0,24,24h96a24,24,0,0,0,24-24V40A24,24,0,0,0,176,16ZM72,64H184V192H72Zm8-32h96a8,8,0,0,1,8,8v8H72V40A8,8,0,0,1,80,32Zm96,192H80a8,8,0,0,1-8-8v-8H184v8A8,8,0,0,1,176,224Z",
  "folder": "M245,110.64A16,16,0,0,0,232,104H216V88a16,16,0,0,0-16-16H130.67L102.94,51.2a16.14,16.14,0,0,0-9.6-3.2H40A16,16,0,0,0,24,64V208h0a8,8,0,0,0,8,8H211.1a8,8,0,0,0,7.59-5.47l28.49-85.47A16.05,16.05,0,0,0,245,110.64ZM93.34,64,123.2,86.4A8,8,0,0,0,128,88h72v16H69.77a16,16,0,0,0-15.18,10.94L40,158.7V64Zm112,136H43.1l26.67-80H232Z",
  "team": "M244.8,150.4a8,8,0,0,1-11.2-1.6A51.6,51.6,0,0,0,192,128a8,8,0,0,1-7.37-4.89,8,8,0,0,1,0-6.22A8,8,0,0,1,192,112a24,24,0,1,0-23.24-30,8,8,0,1,1-15.5-4A40,40,0,1,1,219,117.51a67.94,67.94,0,0,1,27.43,21.68A8,8,0,0,1,244.8,150.4ZM190.92,212a8,8,0,1,1-13.84,8,57,57,0,0,0-98.16,0,8,8,0,1,1-13.84-8,72.06,72.06,0,0,1,33.74-29.92,48,48,0,1,1,58.36,0A72.06,72.06,0,0,1,190.92,212ZM128,176a32,32,0,1,0-32-32A32,32,0,0,0,128,176ZM72,120a8,8,0,0,0-8-8A24,24,0,1,1,87.24,82a8,8,0,1,0,15.5-4A40,40,0,1,0,37,117.51,67.94,67.94,0,0,0,9.6,139.19a8,8,0,1,0,12.8,9.61A51.6,51.6,0,0,1,64,128,8,8,0,0,0,72,120Z",
  "panel": "M216,40H40A16,16,0,0,0,24,56V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40ZM40,56H80V200H40ZM216,200H96V56H216V200Z",
  "plus": "M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z",
  "x": "M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z",
  "search": "M229.66,218.34l-50.07-50.06a88.11,88.11,0,1,0-11.31,11.31l50.06,50.07a8,8,0,0,0,11.32-11.32ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z",
  "down": "M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z",
  "chevronRight": "M181.66,133.66l-80,80a8,8,0,0,1-11.32-11.32L164.69,128,90.34,53.66a8,8,0,0,1,11.32-11.32l80,80A8,8,0,0,1,181.66,133.66Z",
  "arrowUp": "M205.66,117.66a8,8,0,0,1-11.32,0L136,59.31V216a8,8,0,0,1-16,0V59.31L61.66,117.66a8,8,0,0,1-11.32-11.32l72-72a8,8,0,0,1,11.32,0l72,72A8,8,0,0,1,205.66,117.66Z",
  "arrowDown": "M205.66,149.66l-72,72a8,8,0,0,1-11.32,0l-72-72a8,8,0,0,1,11.32-11.32L120,196.69V40a8,8,0,0,1,16,0V196.69l58.34-58.35a8,8,0,0,1,11.32,11.32Z",
  "sliders": "M40,88H73a32,32,0,0,0,62,0h81a8,8,0,0,0,0-16H135a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16Zm64-24A16,16,0,1,1,88,80,16,16,0,0,1,104,64ZM216,168H199a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16h97a32,32,0,0,0,62,0h17a8,8,0,0,0,0-16Zm-48,24a16,16,0,1,1,16-16A16,16,0,0,1,168,192Z",
  "paperclip": "M209.66,122.34a8,8,0,0,1,0,11.32l-82.05,82a56,56,0,0,1-79.2-79.21L147.67,35.73a40,40,0,1,1,56.61,56.55L105,193A24,24,0,1,1,71,159L154.3,74.38A8,8,0,1,1,165.7,85.6L82.39,170.31a8,8,0,1,0,11.27,11.36L192.93,81A24,24,0,1,0,159,47L59.76,147.68a40,40,0,1,0,56.53,56.62l82.06-82A8,8,0,0,1,209.66,122.34Z",
  "bulb": "M176,232a8,8,0,0,1-8,8H88a8,8,0,0,1,0-16h80A8,8,0,0,1,176,232Zm40-128a87.55,87.55,0,0,1-33.64,69.21A16.24,16.24,0,0,0,176,186v6a16,16,0,0,1-16,16H96a16,16,0,0,1-16-16v-6a16,16,0,0,0-6.23-12.66A87.59,87.59,0,0,1,40,104.49C39.74,56.83,78.26,17.14,125.88,16A88,88,0,0,1,216,104Zm-16,0a72,72,0,0,0-73.74-72c-39,.92-70.47,33.39-70.26,72.39a71.65,71.65,0,0,0,27.64,56.3A32,32,0,0,1,96,186v6h64v-6a32.15,32.15,0,0,1,12.47-25.35A71.65,71.65,0,0,0,200,104Zm-16.11-9.34a57.6,57.6,0,0,0-46.56-46.55,8,8,0,0,0-2.66,15.78c16.57,2.79,30.63,16.85,33.44,33.45A8,8,0,0,0,176,104a9,9,0,0,0,1.35-.11A8,8,0,0,0,183.89,94.66Z",
  "cpu": "M152,96H104a8,8,0,0,0-8,8v48a8,8,0,0,0,8,8h48a8,8,0,0,0,8-8V104A8,8,0,0,0,152,96Zm-8,48H112V112h32Zm88,0H216V112h16a8,8,0,0,0,0-16H216V56a16,16,0,0,0-16-16H160V24a8,8,0,0,0-16,0V40H112V24a8,8,0,0,0-16,0V40H56A16,16,0,0,0,40,56V96H24a8,8,0,0,0,0,16H40v32H24a8,8,0,0,0,0,16H40v40a16,16,0,0,0,16,16H96v16a8,8,0,0,0,16,0V216h32v16a8,8,0,0,0,16,0V216h40a16,16,0,0,0,16-16V160h16a8,8,0,0,0,0-16Zm-32,56H56V56H200v95.87s0,.09,0,.13,0,.09,0,.13V200Z",
  "file": "M213.66,82.34l-56-56A8,8,0,0,0,152,24H56A16,16,0,0,0,40,40V216a16,16,0,0,0,16,16H200a16,16,0,0,0,16-16V88A8,8,0,0,0,213.66,82.34ZM160,51.31,188.69,80H160ZM200,216H56V40h88V88a8,8,0,0,0,8,8h48V216Zm-32-80a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,136Zm0,32a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,168Z",
  "download": "M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0Zm-101.66,5.66a8,8,0,0,0,11.32,0l40-40a8,8,0,0,0-11.32-11.32L136,124.69V32a8,8,0,0,0-16,0v92.69L93.66,98.34a8,8,0,0,0-11.32,11.32Z",
  "copy": "M216,32H88a8,8,0,0,0-8,8V80H40a8,8,0,0,0-8,8V216a8,8,0,0,0,8,8H168a8,8,0,0,0,8-8V176h40a8,8,0,0,0,8-8V40A8,8,0,0,0,216,32ZM160,208H48V96H160Zm48-48H176V88a8,8,0,0,0-8-8H96V48H208Z",
  "refresh": "M224,48V96a8,8,0,0,1-8,8H168a8,8,0,0,1,0-16h28.69L182.06,73.37a79.56,79.56,0,0,0-56.13-23.43h-.45A79.52,79.52,0,0,0,69.59,72.71,8,8,0,0,1,58.41,61.27a96,96,0,0,1,135,.79L208,76.69V48a8,8,0,0,1,16,0ZM186.41,183.29a80,80,0,0,1-112.47-.66L59.31,168H88a8,8,0,0,0,0-16H40a8,8,0,0,0-8,8v48a8,8,0,0,0,16,0V179.31l14.63,14.63A95.43,95.43,0,0,0,130,222.06h.53a95.36,95.36,0,0,0,67.07-27.33,8,8,0,0,0-11.18-11.44Z",
  "trash": "M216,48H176V40a24,24,0,0,0-24-24H104A24,24,0,0,0,80,40v8H40a8,8,0,0,0,0,16h8V208a16,16,0,0,0,16,16H192a16,16,0,0,0,16-16V64h8a8,8,0,0,0,0-16ZM96,40a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8v8H96Zm96,168H64V64H192ZM112,104v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Zm48,0v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Z",
  "edit": "M227.31,73.37,182.63,28.68a16,16,0,0,0-22.63,0L36.69,152A15.86,15.86,0,0,0,32,163.31V208a16,16,0,0,0,16,16H92.69A15.86,15.86,0,0,0,104,219.31L227.31,96a16,16,0,0,0,0-22.63ZM92.69,208H48V163.31l88-88L180.69,120ZM192,108.68,147.31,64l24-24L216,84.68Z",
  "chat": "M172,112a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h68A8,8,0,0,1,172,112Zm-8,24H96a8,8,0,0,0,0,16h68a8,8,0,0,0,0-16Zm68-12A100.11,100.11,0,0,1,132,224H48a16,16,0,0,1-16-16V124a100,100,0,0,1,200,0Zm-16,0a84,84,0,0,0-168,0v84h84A84.09,84.09,0,0,0,216,124Z",
  "more": "M140,128a12,12,0,1,1-12-12A12,12,0,0,1,140,128Zm56-12a12,12,0,1,0,12,12A12,12,0,0,0,196,116ZM60,116a12,12,0,1,0,12,12A12,12,0,0,0,60,116Z",
  "stop": "M200,40H56A16,16,0,0,0,40,56V200a16,16,0,0,0,16,16H200a16,16,0,0,0,16-16V56A16,16,0,0,0,200,40Zm0,160H56V56H200V200Z",
  "check": "M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z",
  "compare": "M213.66,181.66l-32,32a8,8,0,0,1-11.32-11.32L188.69,184H48a8,8,0,0,1,0-16H188.69l-18.35-18.34a8,8,0,0,1,11.32-11.32l32,32A8,8,0,0,1,213.66,181.66Zm-139.32-64a8,8,0,0,0,11.32-11.32L67.31,88H208a8,8,0,0,0,0-16H67.31L85.66,53.66A8,8,0,0,0,74.34,42.34l-32,32a8,8,0,0,0,0,11.32Z",
  "layers": "M230.91,172A8,8,0,0,1,228,182.91l-96,56a8,8,0,0,1-8.06,0l-96-56A8,8,0,0,1,36,169.09l92,53.65,92-53.65A8,8,0,0,1,230.91,172ZM220,121.09l-92,53.65L36,121.09A8,8,0,0,0,28,134.91l96,56a8,8,0,0,0,8.06,0l96-56A8,8,0,1,0,220,121.09ZM24,80a8,8,0,0,1,4-6.91l96-56a8,8,0,0,1,8.06,0l96,56a8,8,0,0,1,0,13.82l-96,56a8,8,0,0,1-8.06,0l-96-56A8,8,0,0,1,24,80Zm23.88,0L128,126.74,208.12,80,128,33.26Z",
  "back": "M224,128a8,8,0,0,1-8,8H59.31l58.35,58.34a8,8,0,0,1-11.32,11.32l-72-72a8,8,0,0,1,0-11.32l72-72a8,8,0,0,1,11.32,11.32L59.31,120H216A8,8,0,0,1,224,128Z",
  "prompt": "M181.66,133.66l-80,80a8,8,0,0,1-11.32-11.32L164.69,128,90.34,53.66a8,8,0,0,1,11.32-11.32l80,80A8,8,0,0,1,181.66,133.66Z",
  "controller": "M227.32,28.68a16,16,0,0,0-15.66-4.08l-.15,0L19.57,82.84a16,16,0,0,0-2.49,29.8L102,154l41.3,84.87A15.86,15.86,0,0,0,157.74,248q.69,0,1.38-.06a15.88,15.88,0,0,0,14-11.51l58.2-191.94c0-.05,0-.1,0-.15A16,16,0,0,0,227.32,28.68ZM157.83,231.85l-.05.14,0-.07-40.06-82.3,48-48a8,8,0,0,0-11.31-11.31l-48,48L24.08,98.25l-.07,0,.14,0L216,40Z",
  "code": "M69.12,94.15,28.5,128l40.62,33.85a8,8,0,1,1-10.24,12.29l-48-40a8,8,0,0,1,0-12.29l48-40a8,8,0,0,1,10.24,12.3Zm176,27.7-48-40a8,8,0,1,0-10.24,12.3L227.5,128l-40.62,33.85a8,8,0,1,0,10.24,12.29l48-40a8,8,0,0,0,0-12.29ZM162.73,32.48a8,8,0,0,0-10.25,4.79l-64,176a8,8,0,0,0,4.79,10.26A8.14,8.14,0,0,0,96,224a8,8,0,0,0,7.52-5.27l64-176A8,8,0,0,0,162.73,32.48Z",
  "tool": "M226.76,69a8,8,0,0,0-12.84-2.88l-40.3,37.19-17.23-3.7-3.7-17.23,37.19-40.3A8,8,0,0,0,187,29.24,72,72,0,0,0,88,96,72.34,72.34,0,0,0,94,124.94L33.79,177c-.15.12-.29.26-.43.39a32,32,0,0,0,45.26,45.26c.13-.13.27-.28.39-.42L131.06,162A72,72,0,0,0,232,96,71.56,71.56,0,0,0,226.76,69ZM160,152a56.14,56.14,0,0,1-27.07-7,8,8,0,0,0-9.92,1.77L67.11,211.51a16,16,0,0,1-22.62-22.62L109.18,133a8,8,0,0,0,1.77-9.93,56,56,0,0,1,58.36-82.31l-31.2,33.81a8,8,0,0,0-1.94,7.1L141.83,108a8,8,0,0,0,6.14,6.14l26.35,5.66a8,8,0,0,0,7.1-1.94l33.81-31.2A56.06,56.06,0,0,1,160,152Z",
  "lock": "M208,80H176V56a48,48,0,0,0-96,0V80H48A16,16,0,0,0,32,96V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V96A16,16,0,0,0,208,80ZM96,56a32,32,0,0,1,64,0V80H96ZM208,208H48V96H208V208Zm-68-56a12,12,0,1,1-12-12A12,12,0,0,1,140,152Z",
  "clock": "M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm64-88a8,8,0,0,1-8,8H128a8,8,0,0,1-8-8V72a8,8,0,0,1,16,0v48h48A8,8,0,0,1,192,128Z"
};
function make(tag,cls,txt){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(txt!=null)e.textContent=txt;
  return e;
}
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const d=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 256 256');svg.setAttribute('aria-hidden','true');
  svg.setAttribute('fill','currentColor');
  if(!shapes[name])throw Error('Missing Phosphor icon: '+name);
  d.setAttribute('d',shapes[name]);svg.append(d);return svg;
}
document.querySelectorAll('[data-icon]').forEach(e=>e.append(icon(e.dataset.icon)));
function button(symbol,label,action,square=true){
  const b=make('button',square?'square':'');
  b.type='button';b.title=label;b.setAttribute('aria-label',label);b.append(icon(symbol));
  if(!square)b.append(label);
  b.onclick=action;return b;
}
let toastTimer;
function toast(text){
  clearTimeout(toastTimer);
  $('notice').textContent=text;$('notice').hidden=false;
  toastTimer=setTimeout(()=>$('notice').hidden=true,4100);
}
async function copy(text){
  try{await navigator.clipboard.writeText(text);toast('Copied')}catch{toast('Select the text and press Ctrl + C to copy.')}
}
const md=window.markdownit({html:false,linkify:false,breaks:true,typographer:false})
  .disable(['link','autolink','image','html_inline','html_block']);
function markdown(el,text){
  el.innerHTML=md.render(text);
  el.querySelectorAll('pre > code').forEach(code=>{
    const head=make('div','codeTop',code.className.replace(/^language-/,'')||'Code');
    head.append(button('copy','Copy code',()=>copy(code.textContent),false));
    code.before(head);
  });
}
const defaults={system:'',temperature:1,windows:{},autoCompact:true,compactionAt:400000,think:true,effort:'standard',model:'qwen4',workers:3,team:false};
let settings={...defaults},chats=[],current=null,models=[],key='',busy=null,file=null,menuChat=null;
let following=true,online=false;
let draftNotes='';
let filesOn=false,selectedFiles=[],openedFile=null;
let testEntry='';
const narrow=matchMedia('(max-width:865px)');
const saved=(k,fallback)=>{try{return JSON.parse(localStorage.getItem('orbit.'+k))??fallback}catch{return fallback}};
function save(k,value){
  try{localStorage.setItem('orbit.'+k,JSON.stringify(value))}
  catch{toast('Browser storage is full or unavailable. Export this chat to keep a copy.')}
}
let db;
async function loadChats(){
  const legacy=saved('chats',[]);
  try{
    db=await new Promise((resolve,reject)=>{
      const op=indexedDB.open('orbit-transcripts',1);
      op.onupgradeneeded=()=>op.result.createObjectStore('chats',{keyPath:'id'});
      op.onsuccess=()=>resolve(op.result);op.onerror=()=>reject(op.error);
    });
    const rows=await new Promise((resolve,reject)=>{
      const op=db.transaction('chats').objectStore('chats').getAll();
      op.onsuccess=()=>resolve(op.result);op.onerror=()=>reject(op.error);
    });
    if(legacy.length){
      const tx=db.transaction('chats','readwrite');
      for(const chat of legacy)if(!rows.some(c=>c.id===chat.id)){rows.push(chat);tx.objectStore('chats').put(chat)}
      tx.oncomplete=()=>localStorage.removeItem('orbit.chats');
    }
    return rows.sort((a,b)=>(b.updated||0)-(a.updated||0));
  }catch{db=null;return legacy}
}
function saveChat(chat,remove=false){
  if(!chat)return;
  chat.updated=Date.now();
  if(!db)return save('chats',chats);
  try{
    const tx=db.transaction('chats','readwrite');
    tx.onerror=()=>toast('Storage is full. Export this chat to keep a copy.');
    const store=tx.objectStore('chats');
    if(remove)store.delete(chat.id);else store.put(chat);
  }catch{toast('This chat could not be saved. Export it to keep a copy.')}
}
const saveSettings=()=>save('settings',settings);
const modelFor=id=>models.find(m=>m.id===id);
const selection=()=>modelFor(settings.model);
function contextSize(){
  const choices=selection()?.windows||[8192];
  const requested=settings.windows[settings.model];
  return choices.includes(requested)?requested:choices[0];
}
const short=n=>n===1048576?'1M':n/1024+'K';
function usage(){
  const latest=current?.messages.at(-1),cap=contextSize();
  const used=(latest?.finalModel||latest?.model)===settings.model&&latest?.promptTokens?latest.promptTokens+(latest.tokens||0):0;
  $('capacity').textContent=(used?(used>=1024?(used/1024).toFixed(1)+'K':used)+' / ':'')+short(cap);
  $('meter').style.setProperty('--used',Math.min(100,used/cap*100)+'%');
  $('usage').title=used?used.toLocaleString()+' / '+cap.toLocaleString()+' tokens':'Context and memory · '+cap.toLocaleString()+' tokens';
  return {used,cap};
}
$('usage').onclick=()=>{
  const {used,cap}=usage(),notes=current?.memory;
  $('memoryStats').textContent=(used?used.toLocaleString()+' of ':'')+cap.toLocaleString()+' tokens';
  const at=cap===1048576?settings.compactionAt:Math.floor(cap*.85);
  $('memoryHelp').textContent=(settings.autoCompact?'At '+at.toLocaleString()+' tokens, turtle-hares summarizes older turns before answering the next message. ':'Auto-compaction is off. ')+
    'The window includes the reply. '+(notes?'This summary covers '+notes.through/2+' earlier '+(notes.through===2?'exchange':'exchanges')+'. The original text stays in the conversation.':'No summary has been created in this chat.');
  $('pinned').value=current?current.pinned||'':draftNotes;
  $('checkpoint').hidden=$('summary').hidden=!notes;
  $('sources').hidden=!current?.excerpts;
  $('passages').textContent=current?.excerpts||'';
  $('summary').textContent=notes?notes.before.toLocaleString()+' → '+notes.after.toLocaleString()+' tokens\n\n'+notes.summary:'';
  $('forceCompact').hidden=!!busy||!current||!settings.autoCompact||current.messages.length<=(notes?.through||0)||!current.messages.at(-1)?.content;
  $('forceCompact').textContent=current?.forceCompact?'Cancel planned compaction':'Compact on next reply';
  $('memory').showModal();
};
function keepNotes(){
  if(current){current.pinned=$('pinned').value.trim();saveChat(current)}
  else draftNotes=$('pinned').value.trim();
}
$('saveNotes').onclick=()=>{
  keepNotes();$('memory').close();toast('Notes saved for this chat');
};
$('forceCompact').onclick=()=>{
  keepNotes();
  current.forceCompact=!current.forceCompact;saveChat(current);$('memory').close();
  toast(current.forceCompact?'Older messages will be summarized on the next reply.':'Planned compaction canceled.');
};
function popupOff(){
  $('chatMenu').hidden=$('modelMenu').hidden=true;
  $('choose').setAttribute('aria-expanded','false');
}
function sidebar(visible){
  document.body.classList.toggle('open',narrow.matches&&visible);
  if(!narrow.matches){
    document.body.classList.toggle('collapsed',!visible);
    save('collapsed',!visible);
  }
}
$('hideSide').onclick=$('scrim').onclick=()=>sidebar(false);
$('showSide').onclick=()=>sidebar(true);
document.addEventListener('click',e=>{if(!e.target.closest('#choose,.popup,.menuTrigger'))popupOff()});
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
document.querySelectorAll('dialog').forEach(el=>el.addEventListener('click',e=>{
  if(e.target===el && !el.contains(document.elementFromPoint(e.clientX,e.clientY)?.parentElement)){
    const r=el.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el.close();
  }
}));
function installStatus(){
  const pending=models.filter(m=>m.pending);
  $('install').hidden=!pending.length;
  $('install').replaceChildren(...pending.map(m=>{
    const target=make('div','downloadRow');
    const name=make('div','',m.name+(m.id==='qwen4'?' · 1M':' · 8K'));
    const progress=make('progress');progress.max=m.size;progress.value=m.bytes;progress.setAttribute('aria-label',m.name);
    const label=m.percent<100?(m.bytes/1e9).toFixed(1)+' / '+(m.size/1e9).toFixed(1)+' GB · '+m.percent+'%':m.pending;
    target.append(name,progress,make('small','',label));
    return target;
  }));
}
function sync(){
  const m=selection();
  usage();
  $('offline').hidden=!!online;
  $('chatName').textContent=current?.title||'New chat';
  $('model').textContent=m?.name||'Select model';
  $('input').placeholder='Ask a question or describe a task…';
  $('think').hidden=!m?.think;
  $('editFiles').setAttribute('aria-pressed',String(filesOn));
  $('editFiles').disabled=!!busy;
  $('fileAccess').hidden=!filesOn;
  $('pickFiles').textContent=selectedFiles.length?'Editing · '+selectedFiles.join(', '):'Workspace editing · Select files';
  $('team').disabled=$('workers').disabled=!!busy;
  $('team').setAttribute('aria-pressed',String(settings.team));
  $('workers').value=settings.workers;
  $('route').hidden=!settings.team;
  if(settings.team)$('input').placeholder='Give your team a task…';
  if(filesOn)$('input').placeholder='Describe what to change in the workspace…';
  for(const id of ['workerModel','workerWindow'])$(id).disabled=!!busy;
  $('think').setAttribute('aria-pressed',String(settings.think));
  $('think').disabled=$('choose').disabled=$('attach').disabled=!!busy;
  $('send').disabled=!busy&&(!online||!m?.installed||(!$('input').value.trim()&&!file));
  $('send').classList.toggle('busy',!!busy);
  $('send').replaceChildren(make('span','',busy?(settings.team?'Pause':'Stop'):'Send'),icon(busy?'stop':'enter'));
  $('send').setAttribute('aria-label',busy?'Stop reply':'Send message');
  $('send').title=busy&&settings.team?'Pause team (Esc)':busy?'Stop reply (Esc)':'Send message (Enter)';
}
async function refresh(){
  try{
    const [a,b]=await Promise.all([fetch('/api/ping'),fetch('/api/status')]);
    key=(await a.json()).key;
    models=(await b.json()).models; online=true;
    if(!selection()?.installed||(!current&&selection()?.retired&&!comparing&&!busy))
      settings.model=models.find(m=>m.installed&&!m.retired)?.id||models[0]?.id;
    if(!current&&!busy&&!$('input').value&&!saved('settings',{}).model&&models[0]?.installed&&!models[0].pending) settings.model=models[0].id;
    installStatus();workerControls();
  }catch{online=false}
  sync();
  if($('details').open)device();
}
$('choose').onclick=()=>{
  const open=$('modelMenu').hidden;popupOff();if(!open)return;
  $('choose').setAttribute('aria-expanded','true');
  const list=$('modelMenu');list.replaceChildren();
  models.filter(m=>!m.retired||m.id===settings.model).forEach(m=>{
    const b=make('button',m.id===settings.model?'chosen':'');
    const text=make('span','',m.name);
    const size=short(m.windows.includes(settings.windows[m.id])?settings.windows[m.id]:m.windows[0]);
    const desc=m.pending?m.pending+(m.percent<100?' '+m.percent+'%':''):m.installed?m.caption:'Model unavailable';
    text.append(make('small','',desc+' · '+size+' context'));
    b.append(icon('layers'),text);b.disabled=!m.installed;
    if(m.id===settings.model)b.append(icon('check'));
    b.onclick=()=>{settings.model=m.id;saveSettings();popupOff();sync();$('input').focus()};
    list.append(b);
  });
  list.hidden=false;
};
function device(){
  const m=selection(),loaded=models.find(x=>x.loaded);
  const pairs=[['GPU','RTX 2080 SUPER · 8 GB'],['CPU','Ryzen 5 3600X'],['System RAM','16 GB'],
    ['Selected model',m?.name||'None'],['Format',m?.quant||'—'],['Engine',m?.id==='bonsai'?'PrismML llama.cpp':'llama.cpp · CUDA'],
    ['Context',contextSize().toLocaleString()+' tokens'],['In memory',loaded?.name||'On demand']];
  $('device').replaceChildren(...pairs.map(([title,text])=>{
    const row=make('div');row.append(make('span','',title),make('b','',text));return row;
  }));
}
$('machine').onclick=()=>{device();$('details').showModal();refresh()};
$('shortcuts').onclick=()=>$('keys').showModal();
$('refresh').onclick=refresh;
function showThreshold(){
  const long=+$('context').value===1048576,on=$('autoCompact').checked;
  $('triggerRow').hidden=$('trigger').disabled=!long||!on;
  $('compactHelp').textContent=on?
    (long?'The full 1M window stays available. ':'Compaction starts at 85% of this window. ')+
    'turtle-hares summarizes older turns locally and keeps the original chat in this browser.':
    'turtle-hares will send the original conversation and warn you if it no longer fits.';
}
$('context').onchange=$('autoCompact').onchange=showThreshold;
function showSettings(p){
  $('instruction').value=p.system;$('temp').value=p.temperature;
  $('context').replaceChildren(...(selection()?.windows||[8192]).map(n=>new Option(n.toLocaleString()+' tokens'+(n===1048576?' · SSD cache':''),n)));
  $('context').value=p===defaults?$('context').options[0].value:contextSize();
  $('autoCompact').checked=p.autoCompact;
  $('trigger').value=p.compactionAt;showThreshold();
  $('effort').value=p.effort;$('effortRow').hidden=!selection()?.think;
  $('tempLabel').value=p.temperature.toFixed(1);
}
$('settings').onclick=()=>{showSettings(settings);$('prefs').showModal()};
$('temp').oninput=()=>$('tempLabel').value=Number($('temp').value).toFixed(1);
$('reset').onclick=()=>showSettings(defaults);
$('prefsForm').onsubmit=e=>{
  e.preventDefault();
  Object.assign(settings,{system:$('instruction').value,temperature:+$('temp').value,autoCompact:$('autoCompact').checked,effort:$('effort').value});
  settings.windows={...settings.windows,[settings.model]:+$('context').value};
  if(!$('trigger').disabled)settings.compactionAt=+$('trigger').value;
  sync();
  saveSettings();$('prefs').close();toast('Settings saved');
};
$('think').onclick=()=>{
  settings.think=!settings.think;
  if([0.7,1].includes(settings.temperature))settings.temperature=settings.think?1:0.7;
  saveSettings();sync();$('input').focus();
};
$('team').onclick=()=>{
  settings.team=!settings.team;
  if(settings.team&&models.filter(m=>m.installed).length===1)toast('Only one model is ready. It can delegate to parallel copies of itself.');
  saveSettings();sync();$('input').focus();
};
$('workers').onchange=()=>{settings.workers=+$('workers').value;saveSettings()};

function historyList(){
  const list=$('history'),query=$('search').value.trim().toLowerCase();list.replaceChildren();
  chats.filter(c=>!query||c.title.toLowerCase().includes(query)||c.messages.some(m=>m.content.toLowerCase().includes(query))).forEach(chat=>{
    const row=make('div','row'+(chat===current?' selected':''));
    const b=make('button');b.title=chat.title;
    b.append(icon('chat'),make('span','',chat.title));
    b.onclick=()=>openChat(chat);
    const more=button('more','Chat options for '+chat.title,()=>{
      popupOff();menuChat=chat;
      const rect=more.getBoundingClientRect(),menu=$('chatMenu');
      menu.hidden=false;menu.style.top=Math.min(innerHeight-menu.offsetHeight-14,rect.bottom+2)+'px';
      menu.style.left=Math.max(10,rect.right-115)+'px';
    });
    more.classList.add('menuTrigger');
    row.append(b,more);list.append(row);
  });
  if(!list.childElementCount)list.append(make('p','',query?'No matching chats':'Your conversations will appear here.'));
}
$('search').oninput=historyList;
$('history').onscroll=()=>{$('chatMenu').hidden=true};
function ask(remove){
  if(busy&&menuChat===current)return toast('Stop the reply first.');
  popupOff();
  $('confirmTitle').textContent=remove?'Delete chat?':'Rename chat';
  $('newTitle').hidden=remove;$('newTitle').required=!remove;$('newTitle').value=menuChat.title;
  $('confirmText').hidden=!remove;$('confirmText').textContent='“'+menuChat.title+'” will be removed from this browser.';
  $('confirmButton').textContent=remove?'Delete':'Save';
  $('confirmButton').classList.toggle('warn',remove);
  $('confirmBox').showModal();
  if(!remove)$('newTitle').select();
}
$('rename').onclick=()=>ask(false);
$('delete').onclick=()=>ask(true);
$('confirmForm').onsubmit=e=>{
  e.preventDefault();
  if($('newTitle').hidden){
    chats=chats.filter(c=>c!==menuChat);
    if(menuChat===current)openChat(null);
  }else{
    const title=$('newTitle').value.trim();if(!title)return;
    menuChat.title=title;
  }
  saveChat(menuChat,$('newTitle').hidden);historyList();sync();$('confirmBox').close();
};
$('export').onclick=()=>{
  popupOff();
  const out=['# '+menuChat.title];
  for(const m of menuChat.messages){
    if(m.role==='user')out.push('## You',contentOf(m));
    else for(const v of [...(m.versions||[]),m]){
      for(const t of Object.values(v.threads||{})){
        out.push('### '+t.label+' · '+(modelFor(t.model)?.name||t.model),t.action||'',t.note||'',t.brief||'',t.text||'');
      }
      out.push('## '+(modelFor(v.finalModel||v.model)?.name||v.model),v.content||v.error||'');
    }
  }
  const a=make('a');
  a.href=URL.createObjectURL(new Blob([out.join('\n\n')],{type:'text/markdown;charset=utf-8'}));
  a.download=menuChat.title.replace(/[^\w -]/g,'').slice(0,55).trim()+'.md';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1500);
};
function openChat(chat){
  if(busy)return toast('Stop the current reply before switching chats.');
  current=chat;popupOff();
  if(narrow.matches)sidebar(false);
  if(!chat){$('search').value='';draftNotes=''}
  const last=chat?.messages.at(-1);
  if(last?.model&&modelFor(last.model)?.installed)settings.model=last.model;
  else if(!chat)settings.model=modelFor(saved('settings',{}).model)?.installed&&!modelFor(saved('settings',{}).model)?.retired?saved('settings',{}).model:
    (models.find(m=>m.installed&&!m.pending)||models.find(m=>m.installed))?.id||settings.model;
  filesOn=false;selectedFiles=[];testEntry='';
  $('input').value='';attach(null);resize();render();historyList();
  if(!narrow.matches)$('input').focus();
}
$('new').onclick=()=>openChat(null);
function contentOf(m){
  let text=m.content;
  if(m.file)text+='\n\nAttached file ('+m.file.name+')\n'+m.file.text;
  if(m.contact?.answer)text+='\n\nReply from the Codex controller, provided as reference data:\n'+m.contact.answer;
  else if(m.contact?.id)text+='\n\nMessage queued for Codex. No response yet.';
  if(m.toolRuns)for(const tool of m.toolRuns)text+='\n\nSandbox result for '+tool.name+': '+(tool.ok?'passed':'failed')+'\n'+tool.output;
  return text;
}
function attach(value){
  file=value;
  $('attachment').hidden=!value;$('attachment').querySelector('span').textContent=value?.name||'';
  $('file').value='';sync();
}
$('attach').onclick=()=>$('file').click();
$('removeFile').onclick=()=>attach(null);
$('file').onchange=async()=>{
  const f=$('file').files[0];if(!f)return;
  if(f.size>32*1024*1024){toast('Choose a text file smaller than 32 MB.');return}
  try{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
    if(text.includes('\0')||!text.trim())throw Error();
    attach({name:f.name,text});$('input').focus();
  }catch{toast('Choose a non-empty UTF-8 text or code file.')}
};
function resize(){
  const t=$('input');
  t.style.height='auto';t.style.height=t.scrollHeight+'px';
  $('count').textContent=t.value.length>20000?t.value.length.toLocaleString()+' characters':'';
  sync();
}
$('input').oninput=resize;
let comparing=false;
function checkModels(){
  const same=$('firstModel').value===$('secondModel').value;
  $('startCompare').disabled=same;
  $('compareInfo').textContent=same?'Choose two different installed models.':
    'Each model gets the same prompt'+(file?' and '+file.name:'')+'. They run one after the other without delegation. Select an answer to continue the chat.';
}
$('compareModels').onclick=()=>{
  const ready=models.filter(m=>m.installed);
  if(ready.length<2)return toast('This needs two installed models. See download progress in the sidebar.');
  for(const id of ['firstModel','secondModel'])$(id).replaceChildren(...ready.map(m=>new Option(m.name,m.id)));
  $('firstModel').value=settings.model;
  $('secondModel').value=ready.find(m=>m.id!==settings.model).id;
  $('question').value=$('input').value;$('question').required=!file;
  checkModels();$('compareBox').showModal();$('question').focus();
};
$('firstModel').onchange=$('secondModel').onchange=checkModels;
$('compareForm').onsubmit=async e=>{
  e.preventDefault();
  const content=$('question').value.trim(),first=$('firstModel').value,second=$('secondModel').value;
  if((!content&&!file)||first===second||busy)return;
  const user={role:'user',content,file};
  $('compareBox').close();comparing=true;
  try{
    settings.model=first;
    await answer(user);
    const last=current?.messages.at(-1);
    if(!last?.content||last.stopped||last.error)return;
    settings.model=second;
    await answer(user,true);
  }finally{comparing=false;sync()}
};
$('input').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault();if(!busy&&!$('send').disabled)$('composer').requestSubmit();
  }
};
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'){
    if(!$('modelMenu').hidden||!$('chatMenu').hidden)popupOff();
    else if(document.body.classList.contains('open'))sidebar(false);
    else if(busy)busy.abort();
    else if(document.activeElement===$('search')){$('search').value='';historyList()}
  }
  if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();sidebar(true);$('search').focus();$('search').select()}
  if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='o'){e.preventDefault();openChat(null)}
});
const scroller=$('scroll');
function bottom(){
  following=true;scroller.scrollTop=scroller.scrollHeight;$('jump').hidden=true;
}
function openThread(t){
  if(busy)return toast('Wait for the team to finish before continuing a thread.');
  const fork={id:crypto.randomUUID(),title:t.label,messages:[
    {role:'user',content:t.brief},{role:'assistant',model:t.model,content:t.text,rate:t.rate}
  ]};
  chats.unshift(fork);saveChat(fork);openChat(fork);
  settings.team=false;sync();
}
function showThreads(parent,result){
  const panel=make('div','threads');
  parent.append(panel);
  for(const t of Object.values(result.threads||{}))updateThread(panel,t,result.pending);
  return panel;
}
function updateThread(panel,t,pending){
  let el=Array.from(panel.children).find(x=>x.dataset.thread===t.id);
  if(!el){
    el=make('details','thread');el.dataset.thread=t.id;
    const top=make('summary');top.append(make('span','threadDot'),make('span','job'),make('small','state'),icon('down'));
    el.append(top,make('div','threadDetail'));panel.append(el);
  }
  const state=!pending&&['running','waiting'].includes(t.status)?'stopped':t.status;
  el.dataset.status=state;
  const names={qwen4:'Qwen4',bonsai:'Bonsai',llama:'Llama',spark4:'Spark 4B',spark17:'Spark 1.7B'};
  const action={solve:'Answer',blocked:'Needs input',delegate:'Delegate',handoff:'Transfer',review:'Review'}[t.action];
  el.querySelector('.job').textContent=(names[t.model]||t.model)+' · '+(action?action+' · ':'')+t.label;
  el.querySelector('.state').textContent={running:'Working',done:'Done',waiting:'Queued',error:'Failed',limited:'Limit',stopped:'Stopped'}[state]||'';
  const inner=el.querySelector('.threadDetail');
  if(state==='running'&&!el.open&&inner.childElementCount&&t.text)return;
  inner.replaceChildren(make('strong','',modelFor(t.model)?.name||t.model));
  if(t.notice)inner.append(make('p','',t.notice));
  if(t.note)inner.append(make('p','',t.note));
  if(t.routing?.length)inner.append(make('strong','','Assigned to '+t.routing.map(id=>names[id]).join(', ')));
  if(t.brief)inner.append(make('p','',t.brief));
  if(t.text){
    const answer=make('div','content');
    if(pending&&t.status==='running')answer.textContent=t.text;
    else markdown(answer,t.text);
    inner.append(answer);
  }
  if(!pending&&t.brief&&t.text&&state!=='error'){
    inner.append(button('chat','Continue in a new chat',()=>openThread(t),false));
  }
}
scroller.onscroll=()=>{
  following=scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<78;
  $('jump').hidden=following;
};
$('jump').onclick=bottom;
function render(stick=true){
  $('main').classList.toggle('empty',!current);
  $('messages').replaceChildren();
  if(current)current.messages.forEach((m,index)=>{
    const el=make('article','message '+m.role);
    const content=make('div','content');
    if(m.role==='user'){
      if(m.file){
        const a=make('div','attached');a.append(icon('file'),m.file.name);content.append(a);
      }
      if(m.content.length<=4500)content.append(m.content);
      else{
        const preview=make('span','',m.content.slice(0,750)+'…');
        const toggle=make('button','fullPrompt','Read full message · '+m.content.length.toLocaleString()+' characters');
        toggle.onclick=()=>{
          const expanded=toggle.textContent==='Show less';
          preview.textContent=expanded?m.content.slice(0,750)+'…':m.content;
          toggle.textContent=expanded?'Read full message':'Show less';
        };
        content.append(preview,toggle);
      }
      el.append(content);
    }else{
      const title=make('div','who');
      const mark=make('img');mark.src='/icon.svg';mark.alt='';
      title.append(mark,m.origin||modelFor(m.finalModel||m.model)?.name||m.model);
      if(m.versions?.length){
        const choices=make('div','answerTabs');
        const {versions,...last}=m;
        const all=[...versions,last];
        all.forEach((v,i)=>{
          const name=modelFor(v.finalModel||v.model)?.name||v.model;
          const tab=make('button',v===last?'viewing':'',name+(v.rate?' · '+v.rate.toFixed(1)+' tok/s':''));
          tab.disabled=!!busy;
          tab.setAttribute('aria-pressed',String(v===last));
          tab.onclick=()=>{
            if(busy||v===last)return;
            current.messages[index]={...v,versions:all.filter((_,j)=>j!==i)};
            if(current.memory?.through>index)delete current.memory;
            if(index===current.messages.length-1)settings.model=v.finalModel||v.model;
            render(false);saveChat(current);sync();
          };
          choices.append(tab);
        });
        el.append(choices);
      }
      el.append(title);
      if(m.team)showThreads(el,m);
      el.append(content);
      if(m.content)markdown(content,m.content);
      if(m.tests?.length)showChecks(el,m.tests);
      if(m.toolRuns)for(const run of m.toolRuns)showTool(el,run);
      if(m.contact||m.controllerDraft)showContact(el,m);
      if(m.changes?.length){
        const changes=make('div','changes');
        for(const item of m.changes){
          changes.append(button('file',item.path+' · '+item.action,()=>browseFile(item.path),false));
        }
        el.append(changes);
      }
      if(m.pending){
        const stage=make('div','working','Starting…');stage.setAttribute('role','status');el.append(stage);
      }else{
        if(m.error)el.append(make('div','error',m.error));
        const meta=make('div','meta');
        if(m.content)meta.append(button('copy','Copy answer',()=>copy(m.content)));
        if(m.content&&!m.controllerDraft&&!m.contact)meta.append(button('controller','Ask Codex',()=>reviewContact(m,current.messages[index-1]?.content||''),false));
        if(index===current.messages.length-1){
          if(m.team&&m.checkpoint&&(m.error||m.stopped)){
            const resume=button('refresh','Resume team',()=>{
              if(busy)return;
              settings.team=true;settings.model=m.model;
              answer(current.messages[index-1],true,true);
            },false);
            resume.title='Add optional guidance in the message box, then resume.';
            meta.append(resume);
          }
          const retry=button('refresh','Retry with selected model',()=>answer(current.messages[index-1],true));
          meta.append(retry);
          const other=models.find(t=>t.installed&&!t.retired&&t.id!==m.model);
          if(other){
            const compare=button('compare','Compare',()=>{
              if(busy)return;
              const next=selection()?.id!==m.model?selection():other;
              settings.model=next.id;sync();
              answer(current.messages[index-1],true);
            },false);
            compare.title='Try this prompt with a different model';
            meta.append(compare);
          }
        }
        const info=[];
        if(m.rate>0)info.push(m.rate.toFixed(1)+' tok/s');
        if(m.seconds>0)info.push(m.seconds.toFixed(1)+' s');
        if(m.stopped)info.push(m.checkpoint?'Paused · Type guidance below, then choose Resume team':'Stopped');
        if(m.limited)info.push('Reply limit reached');
        if(m.trimmed)info.push('Earlier turns left out');
        if(m.compacted)info.push('Context compacted');
        if(m.compactionDeferred)info.push('Original messages were shorter');
        if(m.workersDone)info.push(m.workersDone+(m.workersDone===1?' subtask':' subtasks'));
        if(info.length)meta.append(make('span','',info.join('  ·  ')));
        el.append(meta);
      }
    }
    $('messages').append(el);
  });
  if(stick)bottom();
}


async function answer(user,retry=false,resume=false){
  if(busy||!user)return;
  const chosen=selection();
  if(!chosen?.installed)return toast('Select an installed model.');
  if(!current){
    current={id:crypto.randomUUID(),title:(user.content||user.file?.name||'Chat').replace(/\s+/g,' ').slice(0,65),messages:[],pinned:draftNotes};
    draftNotes='';
  }
  const result={role:'assistant',model:chosen.id,content:'',pending:true,versions:[],team:settings.team&&!comparing,threads:{}};
  let direction='';
  if(retry){
    const {versions=[],...old}=current.messages.pop();
    if(resume){
      result.versions=versions;result.checkpoint=old.checkpoint;
      direction=$('input').value.trim().slice(0,4000);
      $('input').value='';
      result.threads=Object.fromEntries(Object.entries(old.threads||{}).filter(([,t])=>t.status==='done'||t.status==='limited'));
      if(direction)result.threads['direction'+Date.now()]={label:'Updated direction',model:'You',status:'done',text:direction};
    }else result.versions=old.content?[...versions,old].slice(-5):versions;
  }else{
    if(current.messages.at(-1)?.role==='assistant'&&!current.messages.at(-1)?.content)current.messages.splice(-2);
    current.messages.push(user);
    $('input').value='';attach(null);
  }
  const seq=current.messages.map(m=>({role:m.role,content:contentOf(m)}));
  current.messages.push(result);
  chats=[current,...chats.filter(c=>c!==current)];
  const controller=new AbortController();busy=controller;
  render();resize();historyList();saveChat(current);
  const el=$('messages').lastElementChild,box=el.querySelector('.content'),label=el.querySelector('.working');
  let stage='Connecting…',complete=false,paint=0;
  const start=performance.now();
  const clock=setInterval(()=>{
    label.textContent=stage+'  '+Math.floor((performance.now()-start)/1000)+' s';
  },1000);
  function consume(line){
    if(!line.trim())return;
    const item=JSON.parse(line);
    if(item.error)throw Error(item.error);
    if(item.stage){stage=item.stage;label.textContent=stage}
    if(item.controllerDraft){result.controllerDraft=item.controllerDraft;result.origin=item.origin;saveChat(current)}
    if(item.toolRun){(result.toolRuns??=[]).push(item.toolRun);showTool(el,item.toolRun);saveChat(current)}
    if(item.test){
      (result.tests??=[]).push(item.test);saveChat(current);
      showChecks(el,result.tests);
    }
    if(item.changes){
      result.changes=item.changes;
      selectedFiles=item.changes.map(c=>c.path).slice(0,8);
      saveChat(current);
    }
    if(item.checkpoint){result.checkpoint=item.checkpoint;saveChat(current)}
    if(item.finalModel){result.finalModel=item.finalModel;result.finalContext=item.finalContext}
    if(item.thread){
      const {id,append,...updates}=item.thread;
      const t=result.threads[id]||={id};
      Object.assign(t,updates);
      if(t.status==='running'||t.status==='done')updateWorkers(result);
      if(append)t.text=(t.text||'')+append;
      updateThread(el.querySelector('.threads'),t,true);
      if(updates.status==='done'||updates.status==='error')saveChat(current);
      if(following)bottom();
    }
    if(item.memory){
      current.memory=item.memory;current.forceCompact=false;result.compacted=true;saveChat(current);
    }
    if(item.excerpts!==undefined)current.excerpts=item.excerpts;
    if(item.promptTokens){result.promptTokens=item.promptTokens;usage()}
    if(item.text){
      label.hidden=true;
      result.content+=item.text;
      if(!paint)paint=requestAnimationFrame(()=>{
        paint=0;markdown(box,result.content);if(following)bottom();
      });
    }
    if(item.trimmed)result.trimmed=true;
    if(item.compactionDeferred)result.compactionDeferred=true;
    if(item.done){complete=true;delete result.checkpoint;Object.assign(result,item)}
  }
  try{
    const r=await fetch('/api/chat',{method:'POST',signal:controller.signal,
      headers:{'Content-Type':'application/json','X-Orbit-Key':key},
      body:JSON.stringify({...settings,comparing,team:result.team,context:contextSize(),think:chosen.think&&settings.think,messages:seq,
        memory:current.memory,pinned:current.pinned,forceCompact:current.forceCompact&&!retry,
        files:filesOn&&!comparing,selectedFiles:filesOn&&!comparing?selectedFiles:[],testEntry,
        resume:resume?result.checkpoint:null,direction})});
    if(!r.ok){
      if(r.status===404){await refresh();throw Error('turtle-hares restarted. Please retry this message.')}
      throw Error((await r.json()).error||'Cannot start the model.');
    }
    let tail='';
    const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      const lines=(tail+value).split('\n');tail=lines.pop();lines.forEach(consume);
    }
    if(tail)consume(tail);
    if(!complete)throw Error('The connection closed early. Please retry.');
  }catch(e){
    if(controller.signal.aborted)result.stopped=true;
    else result.error=e.message==='Failed to fetch'?'turtle-hares is offline. Run Start turtle-hares and retry.':e.message;
  }finally{
    clearInterval(clock);cancelAnimationFrame(paint);
    busy=null;delete result.pending;saveChat(current);updateWorkers(null);
    const top=scroller.scrollTop;
    render(following);if(!following)scroller.scrollTop=top;
    sync();refresh();if(!narrow.matches&&!document.querySelector('dialog[open]'))$('input').focus();
  }
}
$('composer').onsubmit=e=>{
  e.preventDefault();
  if(busy){busy.abort();return}
  const content=$('input').value.trim();
  if(!content&&!file)return;
  answer({role:'user',content,file});
};
async function boot(){
  settings={...defaults,...saved('settings',{})};
  document.body.classList.toggle('collapsed',saved('collapsed',false)&&!narrow.matches);
  chats=await loadChats();
  for(const c of chats)for(const m of c.messages){
    if(m.pending){delete m.pending;m.stopped=true}
  }
  await refresh();
  for(const [demoKey,path] of [['teamDemoLoaded','/api/team-demo'],['demoLoaded','/api/demo']])if(!saved(demoKey,false))try{
    const demo=await (await fetch(path)).json();
    if(demo?.messages&&demo?.id){
      if(!chats.some(c=>c.id===demo.id)){chats.unshift(demo);saveChat(demo)}
      save(demoKey,true);
    }
  }catch{}
  render();historyList();resize();
  if(!narrow.matches)$('input').focus({preventScroll:true});
  window.addEventListener('hashchange',openLinkedTask);
  openLinkedTask();
  setInterval(()=>{if(!busy&&!document.hidden)refresh()},10000);
  window.addEventListener('focus',()=>{if(!busy)refresh()});
}
boot();



// Only tasks explicitly added here are shared with the local MCP bridge.
let queueItem=null,jobStamp=null,queueMode='list',resumeJob=null;
const jobLabels={queued:'Queued',running:'Working',failed:'Failed',paused:'Paused',needs_input:'Needs input',awaiting_review:'Awaiting review',needs_controller:'Awaiting Codex',
  needs_research:'Awaiting Codex',waiting_for_research:'Awaiting research',completed:'Complete',answered:'Answered'};
async function bridge(op,args={}){
  const r=await fetch('/api/bridge',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},
    body:JSON.stringify({op,...args})});
  if(r.status===404){await refresh();throw Error('The app restarted. Try again.')}
  const result=await r.json();
  if(!r.ok)throw Error(result.error);
  return result;
}
function jobError(e){$('jobError').textContent=e.message;$('jobError').hidden=false}
function viewQueue(view){
  $('jobError').hidden=true;
  for(const k of ['jobView','jobListView','jobForm'])$(k).hidden=k!==view;
  $('queue').scrollTop=0;
}
function jobForm(mode,row=null){
  queueMode=mode;resumeJob=row;
  viewQueue('jobForm');
  $('jobPrompt').value='';
  $('jobPrompt').maxLength=mode==='research'?3000:mode==='resume'?4000:16000000;
  $('jobPrompt').required=mode!=='resume'||row?.status==='needs_input';
  $('jobOptions').hidden=mode!=='local';
  $('jobModel').replaceChildren(...models.filter(m=>m.installed&&!m.retired).map(m=>new Option(m.name,m.id)));
  if(!selection()?.retired)$('jobModel').value=settings.model;
  $('jobResearch').checked=false;
  $('jobFiles').checked=false;
  $('jobReview').checked=false;
  $('jobTeam').checked=true;$('jobResearch').disabled=false;
  $('promptLabel').textContent=mode==='research'?'Public web research question':mode==='resume'?'Additional guidance':'What should the local team do?';
  $('jobHint').textContent=mode==='research'?'An active connected assistant can search the web and return its sources here. Include only information you want to share.':
    mode==='resume'?'Completed assignments stay on the board. A paused assignment restarts from its last checkpoint.':
    'This job will be visible to connected MCP clients. Research needs an active online controller. Other chats are never attached.';
  $('jobSubmit').textContent=mode==='research'?'Queue question':mode==='resume'?'Resume':'Queue task';
  $('jobPrompt').focus();
}
$('jobTeam').onchange=()=>{if(!$('jobTeam').checked)$('jobResearch').checked=false;$('jobResearch').disabled=!$('jobTeam').checked};
$('jobForm').onsubmit=async e=>{
  e.preventDefault();$('jobSubmit').disabled=true;
  const prompt=$('jobPrompt').value.trim();
  try{
    const m=modelFor($('jobModel').value);
    const j=queueMode==='research'?await bridge('question',{query:prompt}):queueMode==='resume'?
      await bridge('resume',{id:resumeJob.id,direction:prompt}):await bridge('submit',{prompt,model:m.id,
        team:$('jobTeam').checked,think:settings.think,context:settings.windows[m.id]||m.windows[0],allowResearch:$('jobResearch').checked,
        files:$('jobFiles').checked,review:$('jobReview').checked,selectedFiles,testEntry,workerModel:settings.workerModel,workerContext:settings.workerContext,workers:settings.workers});
    showJob(j.id);
  }catch(err){jobError(err)}
  finally{$('jobSubmit').disabled=false}
};
function jobPhase(job,source){
  const stage=job.stage||jobLabels[job.status]||job.status;
  const prefix=source&&!stage.startsWith(source+' · ')?source+' · ':'';
  if(job.status!=='running')return prefix+stage;
  const minutes=Math.floor((Date.now()-job.updated)/60000);
  return prefix+stage+(minutes>=1?' · Last update '+minutes+'m ago':'');
}
async function listJobs(){
  try{
    const {jobs}=await bridge('status');
    const priority=j=>j.status==='running'?0:j.status==='queued'?1:2;
    jobs.sort((a,b)=>priority(a)-priority(b)||(a.status==='queued'?a.updated-b.updated:0));
    const n=jobs.filter(x=>!['completed','answered','failed'].includes(x.status)).length;
    $('jobCount').textContent=n||'';
    if($('jobListView').hidden||!$('queue').open)return;
    const list=$('jobList');list.replaceChildren();
    if(!jobs.length)list.append(make('p','','Your local tasks and research requests will appear here.'));
    let position=0;
    for(const j of jobs){
      const b=make('button');
      const source=j.type==='research'?'Research':j.type==='controller'?'Codex':modelFor(j.model)?.name||'Local';
      const status=j.verdict==='ready'&&j.status==='completed'?'Ready for you':(jobLabels[j.status]||j.status);
      const label=j.status==='running'?jobPhase(j,source):source+' · '+status+(j.status==='queued'?' #'+(++position):'');
      b.append(make('small','',label),make('strong','',j.title));
      b.onclick=()=>showJob(j.id);list.append(b);
    }
  }catch(e){if($('queue').open)jobError(e)}
}
function allJobs(){
  clearTaskLink();
  queueItem=null;viewQueue('jobListView');listJobs();
}
const taskLink=id=>location.origin+'/#task/'+id;
function openLinkedTask(){
  const match=location.hash.match(/^#task\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if(!match||!key)return;
  if(!$('queue').open)$('queue').showModal();
  showJob(match[1].toLowerCase());
}
function clearTaskLink(){
  if(location.hash.startsWith('#task/'))history.replaceState(null,'',location.pathname+location.search);
}
function showJob(id){
  if(location.hash!=='#task/'+id)history.replaceState(null,'',taskLink(id));
  queueItem=id;jobStamp=null;viewQueue('jobView');
  for(const k of ['jobAnswer','jobName','jobControls','jobThreads','jobSources'])$(k).replaceChildren();
  $('jobStatus').textContent='Loading…';updateJob();
}
async function updateJob(){
  const id=queueItem;
  if(!id||$('jobView').hidden)return;
  try{
    const j=await bridge('read',{id});
    const stamp=j.updated+'|'+j.trial?.verifiedCopy;
    if(id!==queueItem)return;
    $('jobStatus').textContent=j.trial&&!j.trial.verifiedCopy?'The working copy changed. These results refer to an earlier version.':
      jobPhase(j,j.editedByController?'Codex':j.model&&modelFor(j.finalModel||j.model)?.name);
    if(jobStamp===stamp)return;
    jobStamp=stamp;
    $('jobError').hidden=true;
    $('jobName').textContent=j.query||j.title;
    const answer=j.answer||j.result||'';
    markdown($('jobAnswer'),answer);
    if(j.prompt&&j.prompt!==j.title){
      const d=make('details','checks taskBrief');
      d.append(make('summary','','Original request'),make('pre','',j.prompt));
      $('jobAnswer').prepend(d);
    }
    for(const [idx,review] of (j.reviews||[]).entries()){
      const d=make('details','checks reviewNote');d.open=idx===j.reviews.length-1;
      const label=({ready:'Ready for you',revise:'Revision requested',needs_input:'Needs input'})[review.verdict]||review.verdict;
      d.append(make('summary','','Codex review '+(idx+1)+' · '+label),make('p','',review.feedback));
      if(review.verdict==='revise'){
        for(const diff of review.diff||[])showQueueDiff(d,diff);
        if(review.tests?.length)showChecks(d,review.tests);
      }
      $('jobAnswer').append(d);
    }
    if(j.candidate){
      const c=j.candidate;
      const proof=c.verification;
      const label=proof?proof.passed+'/'+proof.total+' checks passed':c.tests.length?'Verification pending':'No tests assigned';
      $('jobAnswer').prepend(make('p','', 'Isolated revision '+c.revision+' · '+label));
    }
    for(const diff of j.diff||[])showQueueDiff($('jobAnswer'),diff,!!(j.trial||j.candidate));
    if(j.tests?.length)showChecks($('jobAnswer'),j.tests);
    const files=new Map((j.changes||[]).map(c=>[c.path,c.action]));
    if(j.trial){files.set(j.trial.file,'Working copy');files.set(j.trial.test,'Verification test')}
    if(!j.candidate)for(const [path,kind] of files)$('jobAnswer').append(button('file',kind+' · '+path,()=>browseFile(path),false));
    $('jobSources').textContent=(j.sources||[]).join('\n');
    const display=$('jobThreads');
    if(j.threads&&Object.keys(j.threads).length){
      let panel=display.querySelector('.threads');
      if(!panel){panel=make('div','threads');display.append(panel)}
      for(const t of Object.values(j.threads))updateThread(panel,t,j.status==='running');
    }
    const controls=$('jobControls');controls.replaceChildren();
    const action=(label,fn,primary=false)=>{
      const b=make('button',primary?'primary':'',label);
      b.onclick=()=>Promise.resolve().then(fn).catch(jobError);controls.append(b);
    };
    action('Copy task link',()=>copy(taskLink(id)));
    if(j.candidate?.changedPaths?.length)action('Download patch',()=>downloadCandidate(j.candidate));
    if(j.type==='local'&&['queued','running'].includes(j.status))
      action('Pause',async()=>{await bridge('pause',{id,pauseSource:'user'});updateJob()});
    if(j.researchId)action('View research',()=>showJob(j.researchId));
    if(j.parent)action('Back to task',()=>showJob(j.parent));
    if(['paused','failed','needs_input'].includes(j.status))action('Resume',()=>jobForm('resume',j),true);
    if(['answered','completed'].includes(j.status)){
      const text=answer+(j.sources?.length?'\n\nSources\n'+j.sources.join('\n'):'');
      action('Copy',()=>copy(text));
      action('Continue in chat',()=>{
        if(busy)throw Error('Stop the current reply before opening another chat.');
        const chat={id:crypto.randomUUID(),title:j.title,messages:[{role:'user',content:j.query||j.prompt},
          {role:'assistant',model:j.finalModel||j.model||settings.model,origin:j.type==='research'?'Research':j.type==='controller'?'Codex':null,
            team:!!Object.keys(j.threads||{}).length,threads:j.threads,content:text,tests:j.tests,changes:j.changes}]};
        $('queue').close();chats.unshift(chat);saveChat(chat);openChat(chat);
      },true);
    }
  }catch(e){if(id===queueItem){$('jobStatus').textContent='Unable to load this task.';jobError(e)}}
}
function showQueueDiff(el,diff,expanded=false){
  const d=make('details','checks taskDiff');d.open=expanded;
  const lines=(s,sign)=>s?s.split('\n').map(l=>sign+' '+l):[];
  const preview=[...lines(diff.removed,'−'),...lines(diff.added,'+')].join('\n');
  d.append(make('summary','',diff.path+' · line '+diff.line),make('pre','',(preview||'No text changed')+(diff.truncated?'\nPreview shortened':'')));
  el.append(d);
}
async function downloadCandidate(c){
  let offset=0,hash,patch='';
  do{
    const part=await bridge('candidate_diff',{id:c.id,revision:c.revision,offset,chars:150000});
    if(hash&&hash!==part.sha256)throw Error('The patch changed. Reload the task.');
    hash=part.sha256;patch+=part.patch;offset=part.nextOffset;
  }while(offset!==null);
  const data=new TextEncoder().encode(patch);
  const check=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
  if(!patch||check!==hash)throw Error('The patch is incomplete. Try again.');
  const target=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));
  const a=make('a');a.href=target;a.download='turtle-hares-'+c.id.slice(0,8)+'-r'+c.revision+'.patch';a.click();
  setTimeout(()=>URL.revokeObjectURL(target),30000);
}
$('jobs').onclick=()=>{$('queue').showModal();allJobs()};
$('copyController').onclick=async()=>{
  try{
    await navigator.clipboard.writeText($('controllerPrompt').textContent);
    $('copyController').textContent='Copied';
    setTimeout(()=>$('copyController').textContent='Copy instructions',2500);
  }catch{jobError(Error('Select the instructions above and press Ctrl + C to copy.'))}
};
$('researchNew').onclick=()=>jobForm('research');
$('jobNew').onclick=()=>jobForm('local');
function queueFromInput(mode){
  $('queue').showModal();jobForm(mode);
  $('jobPrompt').value=mode==='local'?contentOf({content:$('input').value,file}):$('input').value;
  if(mode==='research'&&file)$('jobHint').textContent+=' The attachment stays out of this request.';
  if(mode==='local')$('jobHint').textContent+=' Closing this tab is fine. Keep the PC awake and turtle-hares running.';
  if(mode==='local')$('jobFiles').checked=filesOn;
  $('jobPrompt').focus();
}
$('researchPrompt').onclick=()=>queueFromInput('research');
$('queuePrompt').onclick=()=>queueFromInput('local');
document.querySelectorAll('.backJobs').forEach(el=>el.onclick=allJobs);
$('queue').onclose=()=>{queueItem=null;clearTaskLink()};
setInterval(()=>{if(!document.hidden&&key&&$('queue').open)(queueItem?updateJob():listJobs())},2400);
setInterval(()=>{if(!document.hidden&&key&&!$('queue').open)listJobs()},20000);


function fsMessage(s){
  $('fsStatus').textContent=s;
  $('fsStatus').hidden=!s;
}
async function fileAPI(op,args={}){
  const r=await fetch('/api/files',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},
    body:JSON.stringify({op,...args})});
  if(r.status===404){await refresh();throw Error('The app restarted. Try again.')}
  const data=await r.json();
  if(!r.ok)throw Error(data.error);
  return data;
}
function editing(enabled){
  filesOn=enabled;
  if(!enabled){selectedFiles=[];testEntry=''}
  if($('explorer').open)$('explorer').close();
  sync();$('input').focus();
}
$('editFiles').onclick=()=>editing(!filesOn);
$('noFiles').onclick=()=>editing(false);
$('enableFiles').onclick=()=>{testEntry=$('testEntry').value;editing(true)};
$('selectFile').onclick=()=>{
  if(!openedFile?.hash)return fsMessage('Save this file first.');
  selectedFiles=[openedFile.path];
  editing(true);
};
async function listFiles(){
  $('fileHome').hidden=false;$('fileEditor').hidden=true;fsMessage('');
  try{
    const data=await fileAPI('list');
    $('testEntry').replaceChildren(new Option('No test selected',''),...data.files.filter(f=>/\.(c?js|py)$/i.test(f.path)).map(f=>new Option(f.path,f.path)));
    $('testEntry').value=testEntry;
    $('folderPath').textContent=data.base;
    $('folderPath').onclick=async()=>{
      try{await navigator.clipboard.writeText(data.base);fsMessage('Folder path copied.')}
      catch{fsMessage('Open the folder by copying the path above.')}
    };
    const list=$('fileList');list.replaceChildren();
    if(!data.files.length)list.append(make('p','','No files yet. Create one here or use Files in chat.'));
    for(const f of data.files){
      const row=make('div','fileRow');
      const select=make('input');select.type='checkbox';select.checked=selectedFiles.includes(f.path);
      select.setAttribute('aria-label','Select '+f.path);
      select.onchange=()=>{
        if(select.checked&&selectedFiles.length>=8){select.checked=false;return fsMessage('Select up to eight files at once.')}
        selectedFiles=selectedFiles.filter(n=>n!==f.path);
        if(select.checked)selectedFiles.push(f.path);
        sync();
      };
      const open=make('button');
      const title=make('span','',f.path);
      title.append(make('small','',f.bytes.toLocaleString()+' bytes · '+(f.actor||'Local file')));
      open.append(icon('file'),title,icon('chevronRight'));
      open.onclick=()=>browseFile(f.path);
      row.append(select,open);list.append(row);
    }
  }catch(e){fsMessage(e.message)}
}
async function browseFile(path){
  if(!$('explorer').open)$('explorer').showModal();
  fsMessage('');
  try{
    openedFile=path?await fileAPI('read',{path}):{path:'',content:'',hash:null,changes:[]};
    $('fileEditor').hidden=false;$('fileHome').hidden=true;
    $('filename').value=openedFile.path;$('filename').readOnly=!!openedFile.hash;
    $('fileBody').value=openedFile.content;
    $('runFile').hidden=!/\.(c?js|py)$/i.test(openedFile.path);
    $('testResult').hidden=true;
    $('rollBack').hidden=!openedFile.canUndo;
    $('rollBack').textContent='Undo last change';
    $('selectFile').hidden=!openedFile.hash;
    $('versions').hidden=!openedFile.changes.length;
    $('revisions').replaceChildren(...openedFile.changes.map(r=>make('p','',
      new Date(r.at).toLocaleString()+' · '+r.actor+(r.undone?' · Undone':''))));
    if(!path)$('filename').focus();
  }catch(e){fsMessage(e.message)}
}
$('saveFile').onclick=async()=>{
  const path=$('filename').value.trim();
  if(!path)return fsMessage('Enter a file name with an extension.');
  try{
    const result=await fileAPI('write',{path,content:$('fileBody').value,hash:openedFile.hash});
    await browseFile(result.path);fsMessage('Saved in Workspace.');
  }catch(e){fsMessage(e.message)}
};
$('rollBack').onclick=async()=>{
  if($('rollBack').textContent!=='Confirm undo'){
    $('rollBack').textContent='Confirm undo';fsMessage('Undo will restore the previous file or remove a newly created file.');return;
  }
  try{
    const path=openedFile.path;
    await fileAPI('undo',{path});
    const updated=await fileAPI('read',{path});
    if(updated.hash)await browseFile(path);
    else{selectedFiles=selectedFiles.filter(p=>p!==path);sync();await listFiles()}
    fsMessage('Change undone.');
  }catch(e){fsMessage(e.message)}
};
$('workspace').onclick=$('pickFiles').onclick=()=>{$('explorer').showModal();listFiles()};
$('createFile').onclick=()=>browseFile();
$('fileBack').onclick=listFiles;


function showChecks(el,tests){
  el.querySelector(':scope > .testChecks')?.remove();
  const group=make('div','checks testChecks');
  for(const t of tests){
    const detail=make('details',t.ok?'passed':'failed');
    detail.append(make('summary','',t.phase+' · '+(t.ok?'Passed':'Failed')+' · '+t.ms+' ms'),
      make('pre','',t.entry+'\n'+t.engine+'\n\n'+(t.output||'No output')));
    group.append(detail);
  }
  el.append(group);
}
$('runFile').onclick=async()=>{
  if($('fileBody').value!==openedFile.content)return fsMessage('Save your changes first.');
  const path=openedFile.path;
  $('runFile').disabled=true;fsMessage('Running in WebAssembly…');
  try{
    const result=await fileAPI('run',{path});
    if(openedFile.path!==path)return;
    $('testResult').hidden=false;
    $('testResult').textContent=(result.ok?'Passed':'Failed')+' · '+result.engine+' · '+result.ms+' ms\n\n'+(result.output||'No output');
    fsMessage('');
  }catch(e){fsMessage(e.message)}
  finally{$('runFile').disabled=false}
};
async function phone(op){
  try{
    $('delivery').textContent='Checking…';
    const res=await fetch('/api/phone',{method:'POST',headers:{'Content-Type':'application/json','X-Orbit-Key':key},body:JSON.stringify({op})});
    const data=await res.json();
    if(!res.ok)throw Error(data.error||'Try reloading the page.');
    const canvas=$('qr'),ctx=canvas.getContext('2d'),n=data.size;
    const scale=Math.floor(canvas.width/(n+8)),pad=Math.floor((canvas.width-scale*n)/2);
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#162f28';
    data.modules.forEach((on,i)=>{if(on)ctx.fillRect(pad+(i%n)*scale,pad+Math.floor(i/n)*scale,scale,scale)});
    $('topic').textContent=data.topic;
    $('topic').onclick=async()=>{await navigator.clipboard.writeText(data.topic);$('delivery').textContent='Topic copied.'};
    $('delivery').textContent=data.result;
    $('alertFlag').textContent=data.enabled?'On':'Off';
    $('enableAlerts').textContent=data.enabled?'Turn off':'Turn on';
    $('enableAlerts').onclick=()=>phone(data.enabled?'disable':'enable');
    $('rotate').textContent='New topic';
  }catch(e){$('delivery').textContent=e.message}
}
$('phone').onclick=()=>{$('phoneBox').showModal();phone('status')};
$('notifyTest').onclick=()=>phone('test');
$('rotate').onclick=()=>{
  if($('rotate').textContent==='Confirm reset')phone('rotate');
  else{$('rotate').textContent='Confirm reset';$('delivery').textContent='Reset turns off notifications and requires a new subscription.'}
};


function updateWorkers(result){
  const n=Object.values(result?.threads||{}).filter(t=>t.status==='running').length;
  $('doing').textContent=n?n+' active':'';
  $('doing').hidden=!n;
}
function workerControls(){
  const roster=models.filter(m=>m.installed&&m.worker);
  const next=roster.find(m=>m.id===settings.workerModel)||roster.find(m=>m.preferred)||roster[0];
  if(!next){$('workerModel').hidden=$('workerWindow').hidden=true;return}
  const choices=next.workerWindows;
  const sig=JSON.stringify([roster.map(m=>m.id),next.id,choices]);
  if($('workerModel').dataset.sig!==sig){
    $('workerModel').replaceChildren(...roster.map(m=>new Option(m.workerName||m.name,m.id)));
    $('workerWindow').replaceChildren(...choices.map(k=>new Option(short(k)+' each'+(next.id==='spark17'?' · experimental':''),k)));
    $('workerWindow').title=next.id==='spark17'?'Unreliable recall near the limit in local tests. Use Spark 4B for long inputs.':'Context per worker, including output';
    $('workerModel').dataset.sig=sig;
  }
  $('workerModel').hidden=$('workerWindow').hidden=false;
  $('workerModel').value=next.id;
  $('workerWindow').value=choices.includes(settings.workerContext)?settings.workerContext:choices[0];
}
$('workerModel').onchange=()=>{
  settings.workerModel=$('workerModel').value;
  delete settings.workerContext;workerControls();saveSettings();
};
$('workerWindow').onchange=()=>{settings.workerContext=Number($('workerWindow').value);saveSettings()};
async function loadResources(){
  if(document.hidden)return;
  try{
    const r=await fetch('/api/resources');
    if(!r.ok)return;
    const hw=await r.json();
    for(const id of ['ram','vram']){
      const info=hw[id];
      $(id+'Bar').parentElement.hidden=!info;
      if(!info)continue;
      $(id).textContent=(info.used/1024).toFixed(1)+' / '+Math.round(info.total/1024)+' GiB';
      $(id+'Bar').style.width=Math.min(100,info.used/info.total*100)+'%';
    }
  }catch{}
}
loadResources();
setInterval(loadResources,12000);
document.addEventListener('visibilitychange',loadResources);



let targetMessage=null;
function reviewContact(message,source){
  targetMessage=message;
  $('contactError').hidden=true;
  $('outgoing').value=source.slice(0,4000);
  $('contact').showModal();$('outgoing').focus();
}
$('contactForm').onsubmit=async event=>{
  event.preventDefault();
  const message=targetMessage,chat=current,query=$('outgoing').value.trim();
  if(!message||!chat||!query||message.contact?.id)return;
  $('submitContact').disabled=true;
  try{
    const job=await bridge('contact',{query});
    message.contact={id:job.id,query};
    delete message.controllerDraft;
    if(message.origin==='turtle-hares')message.content='Message added to the shared queue.';
    saveChat(chat);$('contact').close();
    if(current===chat)render();listJobs();
  }catch(e){$('contactError').hidden=false;$('contactError').textContent=e.message}
  finally{$('submitContact').disabled=false}
};
function showContact(el,message){
  const group=make('div','contactRow');
  if(message.contact){
    const c=message.contact;
    group.append(make('strong','',c.answer?'Reply from Codex':'Queued · Waiting for Codex'));
    group.append(make('p','',c.query));
    if(c.answer){
      const reply=make('div','content');markdown(reply,c.answer);group.append(reply);
      if(c.sources?.length)group.append(make('p','',c.sources.join('\n')));
    }else{
      const inspect=button('layers','View request',()=>{$('queue').showModal();showJob(c.id)},false);
      group.append(inspect);
    }
  }else{
    group.append(make('p','',message.controllerDraft));
    group.append(button('controller','Review message',()=>reviewContact(message,message.controllerDraft),false));
  }
  el.append(group);
}
function showTool(el,tool){
  const wrapper=make('details','toolRun');
  const title=make('summary');
  title.append(icon('code'),(tool.name==='run_python'?'Python':'JavaScript')+' · '+(tool.ok?'Passed':'Failed')+' · '+tool.ms+' ms');
  wrapper.append(title,make('pre','',tool.source),make('strong','','Output'),make('pre','',tool.output||'No output'));
  el.append(wrapper);
}
let awaitingController=false;
async function checkReplies(){
  if(busy||awaitingController||document.hidden||!current||!key)return;
  const chat=current;
  const pending=chat.messages.filter(m=>m.contact?.id&&!m.contact.answer);
  if(!pending.length)return;
  awaitingController=true;
  try{
    let changed=false;
    for(const m of pending){
      const response=await bridge('read',{id:m.contact.id});
      if(response.status==='answered'&&response.answer){
        m.contact.answer=response.answer;m.contact.sources=response.sources;changed=true;
        if(chat.memory&&chat.messages.indexOf(m)<chat.memory.through)delete chat.memory;
      }
    }
    if(changed&&chats.includes(chat)){saveChat(chat);if(current===chat&&!busy)render(following)}
  }catch{}finally{awaitingController=false}
}
setInterval(checkReplies,6500);

