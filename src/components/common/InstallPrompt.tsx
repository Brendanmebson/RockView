import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { Close, Download, IosShare } from '@mui/icons-material';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISSED_UNTIL_KEY = 'rockview-install-prompt-dismissed-until';
const DISMISS_DURATION = 30 * 24 * 60 * 60 * 1000;

const isIosDevice = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

const InstallPrompt = () => {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [ready, setReady] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);

  useEffect(() => {
    const dismissedUntil = Number(localStorage.getItem(DISMISSED_UNTIL_KEY) || 0);
    const alreadyInstalled = isStandalone();
    setIsIos(isIosDevice());
    setDismissed(dismissedUntil > Date.now() || alreadyInstalled);
    setReady(true);

    if (dismissedUntil > Date.now() || alreadyInstalled) {
      return;
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setInstallEvent(null);
      setDismissed(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const dismissPrompt = () => {
    localStorage.setItem(DISMISSED_UNTIL_KEY, String(Date.now() + DISMISS_DURATION));
    setDismissed(true);
  };

  const installApp = async () => {
    if (isIos || !installEvent) {
      setInstallHelpOpen(true);
      return;
    }

    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    setInstallEvent(null);
    if (choice.outcome === 'accepted') setDismissed(true);
  };

  const isVisible = ready && !dismissed;
  if (!isVisible) return null;

  return (
    <>
      <Snackbar
        open
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ mb: { xs: 1, sm: 2 }, mx: 1, width: { xs: 'calc(100% - 16px)', sm: 'auto' } }}
      >
        <Alert
          severity="info"
          icon={<Download />}
          action={
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Button color="inherit" size="small" onClick={() => void installApp()}>
                Install
              </Button>
              <IconButton aria-label="Dismiss install prompt" color="inherit" size="small" onClick={dismissPrompt}>
                <Close fontSize="small" />
              </IconButton>
            </Stack>
          }
          sx={{ alignItems: 'center', width: '100%' }}
        >
          Add RockView to your device for easy access.
        </Alert>
      </Snackbar>

      <Dialog open={installHelpOpen} onClose={() => setInstallHelpOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{isIos ? 'Add RockView to Home Screen' : 'Install RockView'}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pb: 1 }}>
            {isIos ? (
              <>
                <Typography>In Safari, tap the Share button, then choose “Add to Home Screen”.</Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <IosShare color="primary" />
                  <Typography variant="body2" color="text.secondary">Share</Typography>
                  <Typography variant="body2" color="text.secondary">→</Typography>
                  <Typography variant="body2" color="text.secondary">Add to Home Screen</Typography>
                </Stack>
              </>
            ) : (
              <Typography>
                Open your browser menu and choose “Install RockView” or “Add to Home Screen”.
              </Typography>
            )}
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default InstallPrompt;