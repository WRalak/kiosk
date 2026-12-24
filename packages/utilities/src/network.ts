import * as Network from 'expo-network';

/** Calls `tell` with whether the phone has a connection, now and at every change. Returns a way to stop. */
export function watchNetwork(tell: (online: boolean) => void): () => void {
  const apply = (s: Network.NetworkState) => tell(s.isConnected !== false && s.isInternetReachable !== false);
  void Network.getNetworkStateAsync()
    .then(apply)
    .catch(() => {});
  const subscription = Network.addNetworkStateListener(apply);
  return () => subscription.remove();
}
