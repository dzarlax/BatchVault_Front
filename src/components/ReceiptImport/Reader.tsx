import { useEffect, useRef, useState } from 'react';
import { Button, Form, Alert } from 'react-bootstrap';
import useTranslation from 'next-translate/useTranslation';
import { FaCamera, FaImage } from 'react-icons/fa';
import { fiscalURL } from '../../utils/receiptImports';
import styles from './receipt.module.css';

type Props = { busy: boolean; submit: (url: string) => void; manual: () => void };

export default function Reader({ busy, submit, manual }: Props) {
  const { t } = useTranslation('common');
  const [link, setLink] = useState('');
  const [camera, setCamera] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [choices, setChoices] = useState<string[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(submit);
  latest.current = submit;

  const accept = (urls: string[]) => {
    setCamera(false);
    if (urls.length === 0) setError('receiptUnreadable');
    if (urls.length === 1) latest.current(urls[0]);
    else setChoices(urls);
  };

  useEffect(() => {
    if (!camera) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
    };
    const end = () => {
      stop();
      setCamera(false);
    };
    const open = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
        if (stopped || !video.current) return stop();
        const element = video.current;
        element.srcObject = stream;
        await element.play();
        const { decode } = await import('./decode');
        const scan = () => {
          if (stopped) return;
          try {
            const urls = decode(element);
            if (urls.length) {
              stop();
              accept(urls);
            } else timer = setTimeout(scan, 350);
          } catch {
            end();
            setError('receiptUnreadable');
          }
        };
        scan();
      } catch {
        if (!stopped) {
          end();
          setError('receiptCameraDenied');
        }
      }
    };
    void open();
    document.addEventListener('visibilitychange', end);
    return () => { stop(); document.removeEventListener('visibilitychange', end); };
  }, [camera]);

  const fromFile = async (image: File) => {
    setChoices([]);
    setError('');
    setLoading(true);
    const src = URL.createObjectURL(image);
    try {
      const photo = new Image();
      photo.src = src;
      await photo.decode();
      const { decode } = await import('./decode');
      if (file.current) accept(decode(photo));
    } catch {
      setError('receiptUnreadable');
    } finally {
      URL.revokeObjectURL(src);
      setLoading(false);
    }
  };

  return (
    <>
      <p>{t('receiptReadHelp')}</p>
      {error && <Alert variant="warning" role="alert">{t(error)}</Alert>}
      {camera && <video className={styles.video} playsInline muted ref={video} />}
      <fieldset disabled={busy || loading}>
        <div className={styles.grid}>
          <Button onClick={() => { setChoices([]); setError(''); setCamera(!camera); }}>
            <FaCamera className="me-2" />{t(camera ? 'receiptStop' : 'receiptCamera')}
          </Button>
          <Button variant="outline-primary" disabled={camera} onClick={() => file.current?.click()}>
            <FaImage className="me-2" />{t('receiptPhoto')}
          </Button>
          <input type="file" hidden ref={file} accept="image/*" onChange={event => {
            const image = event.target.files?.[0];
            event.target.value = '';
            if (image) void fromFile(image);
          }} />
        </div>
        {choices.length > 1 && <div className="mt-3">
          <p>{t('receiptSeveral')}</p>
          {choices.map((url, i) => <Button key={i} variant="outline-primary" className="me-2" onClick={() => submit(url)}>
            {t('receiptCode')} {i + 1}
          </Button>)}
        </div>}
        {!camera && <Form className="mt-4" onSubmit={event => {
          event.preventDefault();
          const url = fiscalURL(link);
          if (!url) return setError('receiptInvalid');
          setError('');
          setLink('');
          submit(url);
        }}>
          <Form.Group controlId="receipt-link">
            <Form.Label>{t('receiptLink')}</Form.Label>
            <Form.Control type="url" autoComplete="off" spellCheck={false} placeholder="https://suf.purs.gov.rs/v/?vl=…"
              value={link} onChange={e => setLink(e.target.value)} />
          </Form.Group>
          <Button type="submit" disabled={!link.trim()} className="w-100 mt-3">{t('receiptOpen')}</Button>
        </Form>}
      </fieldset>
      <Button variant="link" disabled={busy || loading} onClick={manual} className="mt-3 px-0">{t('receiptManual')}</Button>
      {loading && <div role="status">{t('loading')}</div>}
    </>
  );
}
