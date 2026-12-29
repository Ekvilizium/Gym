export function ask(message, accept = 'Подтвердить') {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Подтверждение');
  const description = document.createElement('p');
  description.textContent = message;
  const form = document.createElement('form');
  form.method = 'dialog';
  form.className = 'row';
  const cancel = document.createElement('button');
  cancel.value = 'cancel';
  cancel.textContent = 'Отмена';
  cancel.autofocus = true;
  const confirm = document.createElement('button');
  confirm.value = 'accept';
  confirm.className = 'primary';
  confirm.textContent = accept;
  form.append(cancel, confirm);
  dialog.append(description, form);
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      const accepted = dialog.returnValue === 'accept';
      dialog.remove();
      resolve(accepted);
    }, { once: true });
    dialog.showModal();
  });
}
