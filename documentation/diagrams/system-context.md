# System context

```mermaid
flowchart TB
  customer([Customer]) --> K
  shop([Shop owner and staff]) --> K
  rider([Rider]) --> K
  staff([KIOSK staff, six roles]) --> K
  K[KIOSK<br/>three phone apps, a staff console, one backend]
  K <-->|collect, check, pay out| mpesa[Safaricom Daraja]
  K <-->|collect, check| others[Airtel Money, MTN MoMo, Paystack<br/>only where their keys are set]
  K -->|codes and urgent news| sms[Africa's Talking]
  K -->|notifications| expo[Expo push] --> fcm[Google FCM and Apple APNs]
  K -->|photos and documents| s3[S3-compatible storage]
  K -->|alerts| alerts[Chat webhook, staff phones, uptime service]
  maps[Google Maps on Android and the console, Apple Maps on iPhone] --> K
```

None of these services has been reached yet with real keys. In tests, each is replaced by a stand-in.
