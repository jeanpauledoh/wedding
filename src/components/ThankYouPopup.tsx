import { Trans } from '@lingui/react/macro';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { useEffect, useState } from 'react';
import { CameraIcon, FlowerIcon } from './Icons';
import { useGuest } from '../context/GuestContext';

export function ThankYouPopup() {
  useLingui();

  const { photos: photosEnabled } = useGuest();
  const [isVisible, setVisible] = useState(true);

  const dismiss = () => {
    setVisible(false);
  };

  useEffect(() => {
    if (!isVisible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [isVisible]);

  if (!isVisible) return null;

  const goToPhotos = () => {
    dismiss();
    const section = document.getElementById('share-photos');
    section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('open-photo-upload'));
    }, 350);
  };

  return (
    <div
      className="thanks-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="thanks-modal" role="dialog" aria-modal="true" aria-label={t`Thank you`}>
        <button type="button" className="thanks-modal-close" aria-label={t`Close`} onClick={dismiss}>
          ×
        </button>
        <div className="thanks-modal-body">
          <p className="thanks-modal-title">
            <Trans>Thank you for celebrating with us!</Trans>
          </p>
          <p className="thanks-modal-text">
            <Trans>
              Thank you so much for being part of our celebration. We were so happy to have you there, and
              we hope you had as much fun as we did and that the celebration will stay in your memory for a
              long time.
            </Trans>{' '}
            <FlowerIcon className="thanks-modal-flower" />
          </p>
          {photosEnabled && (
            <p className="thanks-modal-text thanks-modal-text--lead">
              <Trans>If you like, feel free to upload your photos from the evening!</Trans>
            </p>
          )}
          {photosEnabled && (
            <div className="thanks-modal-actions">
              <button type="button" className="btn-ec btn-ec--gold thanks-modal-cta" onClick={goToPhotos}>
                <CameraIcon />
                <Trans>Share your photos</Trans>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
