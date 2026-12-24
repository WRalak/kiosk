# Where the money goes

An example at launch prices: goods 800, delivery 80 (2 to 4 km), service fee 15, commission 5%, rider pay 90. The
customer pays 895 by M-Pesa.

```mermaid
flowchart LR
  subgraph S0["When paid"]
    mpesa1[mpesa +895] --- dep1[customer_deposits +895]
  end
  subgraph S1["When delivered, in one transaction"]
    dep2[customer_deposits −895] --> clear[order_clearing]
    clear -->|800 sale| biz[business_payable]
    clear -->|80 delivery_fee| del[delivery_revenue]
    clear -->|15 service_fee| svc[service_fee_revenue]
    biz -->|40 commission| com[commission_revenue]
  end
  subgraph S2["When the trip ends"]
    cost[rider_cost 90] --> rider[rider_payable]
    cost -->|10 the fee didn't cover| sub[delivery_subsidy_cost]
  end
  subgraph S3["When staff approve a payout"]
    biz2[business_payable −760] --> transit[payouts_in_transit] --> mpesa2[mpesa −760]
  end
  dep1 -.-> dep2
  biz -.->|760 left| biz2
```

`order_clearing` is back at zero after each order. The hourly check looks for one that isn't.
