/* eslint-disable simple-import-sort/imports -- Sanitize and claim URL login before other startup modules */
import { getPendingWebLogin } from './util/routing';
import { webLoginHandoffPromise } from './util/webLoginHandoff';
import './util/handleError';
import './util/setupServiceWorker';
// Nadwa: seed the cached auth state from our session before the global store reads it.
import './api/nadwa/boot';
import './global/init';

import TeactDOM from './lib/teact/teact-dom';
import {
  getActions, getGlobal,
} from './global';

import {
  DEBUG, STRICTERDOM_ENABLED,
} from './config';
import { enableStrict, requestMutation } from './lib/fasterdom/fasterdom';
import { selectChat, selectCurrentMessageList, selectPeerFullInfo, selectTabState } from './global/selectors';
import { selectSharedSettings } from './global/selectors/sharedState';
import { betterView } from './util/betterView';
import { IS_TAURI } from './util/browser/globalEnvironment';
import listenOtherClients from './util/browser/listenOtherClients';
import { requestGlobal, subscribeToMultitabBroadcastChannel } from './util/browser/multitab';
import { establishMultitabRole, subscribeToMasterChange } from './util/establishMultitabRole';
import { initGlobal } from './util/init';
import { initLocalization, loadAndChangeLanguage, loadFallbackPack } from './util/localization';
import { Bundles, loadBundle } from './util/moduleLoader';
import { getDek, getDekGeneration } from './util/passcode';
import { initAutolock } from './util/passcode/autolock';
import { subscribeToPasscodeChannel } from './util/passcode/channel';
import { initPasscodeNavigation } from './util/passcode/navigation';
import { checkAndAssignPermanentWebVersion } from './util/permanentWebVersion';
import { onBeforeUnload } from './util/schedulers';
import { checkSessionLocked, hasStoredSession } from './util/sessions';
import initTauriApi from './util/tauri/initTauriApi';
import setupTauriListeners from './util/tauri/setupTauriListeners';
import updateWebmanifest from './util/updateWebmanifest';
import { prepareApiWorker } from './api/gramjs';

import App from './components/App';

import './assets/fonts/roboto.css';
import './styles/index.scss';

if (STRICTERDOM_ENABLED) {
  enableStrict();
}

if (IS_TAURI) {
  initTauriApi();
  setupTauriListeners();
}

const initializationPromise = init();

async function init() {
  await webLoginHandoffPromise;

  if (DEBUG) {
    // eslint-disable-next-line no-console
    console.log('>>> INIT');
  }

  if (!(window as any).isCompatTestPassed) return;

  checkAndAssignPermanentWebVersion();
  listenOtherClients();

  subscribeToMultitabBroadcastChannel();
  subscribeToPasscodeChannel(loadPasscodeActions);
  initPasscodeNavigation(getDek, getDekGeneration);
  const isFirstTab = await requestGlobal(APP_VERSION);

  if (isFirstTab && !checkSessionLocked() && hasStoredSession()) {
    // Load the worker while restoring the cache. Only `initApi` sends session data after the lock and role checks.
    prepareApiWorker();
  }

  void loadFallbackPack();

  await initGlobal();

  getActions().init();

  initAutolock();

  try {
    const g0 = getGlobal();

    getActions().updateShouldEnableDebugLog();

    getActions().updateShouldDebugExportedSenders();

  } catch (err) {

  }

  const global = getGlobal();
  const isAuthorized = global.auth.state === 'authorizationStateReady';
  if (isAuthorized) void loadBundle(Bundles.Main);

  initLocalization(selectSharedSettings(global).language, true);

  // This build has no Telegram auth flow, which is where the app normally picks a language,
  // so nothing would ask for a lang pack and the shell would stay English. The provider
  // serves an Arabic pack; ask for it once the store is up.
  setTimeout(() => {
    void loadAndChangeLanguage('ar').then((ok) => {
      if (!ok) return;
      // The app ships no RTL handling of its own; the direction attribute flips the flex
      // rows the layout is built from.
      document.documentElement.dir = 'rtl';
      document.documentElement.lang = 'ar';
    });
  }, 2500);

  subscribeToMasterChange((isMasterTab, isProvisional) => {
    try {
      getActions()
        .switchMultitabRole({ isMasterTab, isProvisional }, { forceSyncOnIOs: true });
    } catch (err) {

    }
  });
  const shouldReestablishMasterToSelf = Boolean(getPendingWebLogin()) || !isAuthorized;

  try {
    establishMultitabRole(isFirstTab, shouldReestablishMasterToSelf);

  } catch (err) {

  }

  if (DEBUG) {
    // eslint-disable-next-line no-console
    console.log('>>> START INITIAL RENDER');
  }

  requestMutation(() => {

    updateWebmanifest();

    TeactDOM.render(
      <App />,
      document.getElementById('root')!,
    );

    betterView();
  });

  if (DEBUG) {
    // eslint-disable-next-line no-console
    console.log('>>> FINISH INITIAL RENDER');
  }

  if (DEBUG) {
    document.addEventListener('dblclick', () => {
      const currentGlobal = getGlobal();
      const currentMessageList = selectCurrentMessageList(currentGlobal);
      // eslint-disable-next-line no-console
      console.warn('TAB STATE', selectTabState(currentGlobal));
      // eslint-disable-next-line no-console
      console.warn('GLOBAL STATE', currentGlobal);
      if (currentMessageList) {
        // eslint-disable-next-line no-console
        console.warn(
          'CURRENT MESSAGE LIST',
          selectChat(currentGlobal, currentMessageList.chatId),
          selectPeerFullInfo(currentGlobal, currentMessageList.chatId),
          currentGlobal.messages.byChatId[currentMessageList.chatId],
        );
      }
    });
  }
}

async function loadPasscodeActions() {
  await Promise.all([loadBundle(Bundles.Main), initializationPromise]);
  return getActions();
}

onBeforeUnload(() => {
  const actions = getActions();
  actions.leaveGroupCall?.({ isPageUnload: true });
  actions.hangUp?.({ isPageUnload: true });
});
