// src/lib/securityUtils.ts

/**
 * Escapes untrusted text for safe insertion into HTML markup or attributes.
 */
export const escapeHtml = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/**
 * Strips PostgREST / filter syntax metacharacters from dynamic user or scanner
 * inputs before interpolating into `.or(...)` filter strings.
 */
export const sanitizeFilterValue = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[,()*'"\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Neutralizes spreadsheet formula triggers (=, +, -, @, tab, CR) and quotes CSV cells safely.
 */
export const sanitizeCsvCell = (value: unknown): string => {
  if (value === null || value === undefined) return '""';
  let str = String(value);

  // Protect against Excel / Google Sheets formula execution (including leading whitespace variants)
  if (/^[\t\r ]*[=+\-@]/.test(str) || /^[\t\r]/.test(str)) {
    str = `'${str}`;
  }

  return `"${str.replace(/"/g, '""')}"`;
};

/**
 * Prints an HTML document cleanly via a hidden same-origin iframe without
 * requiring unsafe popup windows (`window.open('', '_blank')`) or inline `<script>` tags.
 */
export const printHtmlInHiddenFrame = (
  htmlDocument: string,
  options?: { title?: string; cleanupDelayMs?: number }
): Promise<boolean> => {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      resolve(false);
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let finished = false;
    const cleanup = () => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const triggerPrint = () => {
      if (finished) return;
      finished = true;

      try {
        const frameWin = iframe.contentWindow;
        if (!frameWin) {
          cleanup();
          resolve(false);
          return;
        }

        const imgs = Array.from(iframe.contentDocument?.images || []);
        const imagePromises = imgs.map(
          (img) =>
            new Promise<void>((imgResolve) => {
              if (img.complete) {
                imgResolve();
                return;
              }
              const timer = setTimeout(imgResolve, 1200);
              img.addEventListener(
                'load',
                () => {
                  clearTimeout(timer);
                  imgResolve();
                },
                { once: true }
              );
              img.addEventListener(
                'error',
                () => {
                  clearTimeout(timer);
                  imgResolve();
                },
                { once: true }
              );
            })
        );

        Promise.all(imagePromises).finally(() => {
          setTimeout(() => {
            try {
              frameWin.focus();
              frameWin.print();
              resolve(true);
            } catch {
              resolve(false);
            } finally {
              setTimeout(cleanup, options?.cleanupDelayMs ?? 1500);
            }
          }, 180);
        });
      } catch {
        cleanup();
        resolve(false);
      }
    };

    iframe.onload = triggerPrint;
    iframe.srcdoc = htmlDocument;
    document.body.appendChild(iframe);

    // Fallback trigger in case `onload` fires synchronously or is skipped by WebView
    setTimeout(triggerPrint, 350);
  });
};
