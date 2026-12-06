import { useEffect } from 'react';
import { useUserContext } from '../../context/page-data';

export function useDocumentTheme(): 'dark' | 'light' {
  const user = useUserContext();
  const theme = user.theme === 'dark' ? 'dark' : 'light';

  useEffect(() => {
    document.documentElement.classList.toggle('theme--dark', theme === 'dark');
    document.documentElement.classList.toggle('theme--light', theme === 'light');
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return theme;
}
