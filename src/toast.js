// The message in the corner of a page: #customToast, shown with Bootstrap.

const DISC = 'M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2Z';
const ERROR = ['#F44336', `${DISC}M13 17H11V15H13V17ZM13 13H11V7H13V13Z`];
const ICONS = {
	success: ['#4CAF50', `${DISC}M10 17L5 12L6.41 10.59L10 14.17L17.59 6.58L19 8L10 17Z`],
	error: ERROR,
	danger: ERROR,
	info: ['#2196F3', `${DISC}M13 17H11V11H13V17ZM13 9H11V7H13V9Z`],
	warning: ['#FFC107', 'M1 21H23L12 2L1 21ZM13 18H11V16H13V18ZM13 14H11V10H13V14Z']
};

let timer;

/**
 * Shows text, which is HTML, for ms milliseconds, or until a click with 0.
 * type: success, error (or danger), info, warning, or none.
 */
export function showToast(text, ms, type) {
	const element = document.getElementById('customToast');
	const body = document.getElementById('customToastBody');
	const Toast = globalThis.bootstrap?.Toast;
	if (!element || !body || !Toast) return;

	element.classList.remove('bg-success', 'bg-danger', 'bg-warning', 'bg-primary', 'bg-info');
	element.classList.add('bg-dark', 'text-white');
	body.classList.remove('text-white');

	const [fill, path] = ICONS[type] ?? [];
	const icon = path
		? `<svg class="me-2" width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="vertical-align: middle;"><path d="${path}" fill="${fill}"/></svg>`
		: '';
	body.innerHTML = `<div style="display: flex; align-items: center;">${icon}<span>${text}</span></div>`;

	const toast = new Toast(element);
	toast.show();

	clearTimeout(timer);
	element.onclick = null;
	if (ms > 0) timer = setTimeout(() => toast.hide(), ms);
	else element.onclick = () => toast.hide();
}
