// Runs before the page is drawn, so that it never flashes in the wrong colours.
try {
  const choice = localStorage.getItem('skillbridge-theme');
  if (choice === 'light' || choice === 'dark') document.documentElement.dataset.theme = choice;
} catch { /* Storage can be switched off. Then the system decides. */ }
