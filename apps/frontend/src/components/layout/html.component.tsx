'use client';
import { FC, useEffect, useState } from 'react';
import { useTranslationSettings } from '@postmill-ai/react/translation/get.transation.service.client';
import { cookieName, languages } from '@postmill-ai/react/translation/i18n.config';

export const HtmlComponent: FC = () => {
  const settings = useTranslationSettings();
  const [dir, setDir] = useState(settings.dir());

  // Post-hydration default-language adoption (§36): when a fresh visitor has no
  // explicit `i18next` cookie, adopt the server-rendered `<html lang="vi">` after
  // hydration completes so SSR and initial client render match (no React #418).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const hasCookie = document.cookie
      .split(';')
      .some((part) => part.trim().startsWith(`${cookieName}=`));
    if (hasCookie) return;
    const htmlLang = (document.documentElement.lang || '').trim().toLowerCase();
    if (
      htmlLang &&
      (languages as readonly string[]).includes(htmlLang) &&
      settings.resolvedLanguage !== htmlLang
    ) {
      void settings.changeLanguage(htmlLang);
    }
  }, [settings]);

  useEffect(() => {
    const handler = () => {
      setDir(settings.dir());
    };
    settings.on('languageChanged', handler);

    return () => {
      settings.off('languageChanged', handler);
    };
  }, [settings]);

  useEffect(() => {
    const htmlElement = document.querySelector('html');
    if (htmlElement) {
      htmlElement.setAttribute('dir', dir);
    }
  }, [dir]);

  return null;
};
