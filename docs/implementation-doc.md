# Project Build Specification: AI Inventory & Procurement Agents

## 1. Project Overview

Build a working prototype of an AI-powered inventory and procurement automation platform.

The platform will demonstrate how two AI agents — an **Inventory Agent** and a **Procurement Agent** — can coordinate to monitor inventory, identify replenishment requirements, source suppliers, compare quotations, request approval, create purchase orders and replenish stock.

The application should integrate with an existing inventory management system rather than build its own complete inventory management solution.

For the first implementation, use **Zoho Inventory as the primary external inventory system**.

The application must also include a deterministic Consumption Simulator that simulates business activities consuming inventory. This allows us to demonstrate the complete replenishment cycle without depending on actual customer orders or production activity.

### Product concept

An AI-powered procurement layer that connects to existing inventory and ERP platforms to automate purchasing and replenishment workflows.

### Core value proposition

Businesses should be able to keep using their existing ERP or inventory management systems while our AI agents monitor inventory, identify purchasing needs and coordinate procurement activities.

### Main demonstration

The user should be able to:

1. Connect a Zoho Inventory account.
2. Import inventory products and stock information.
3. Configure reorder thresholds and target stock levels.
4. Start a consumption simulation.
5. Watch inventory levels decrease.
6. Watch the Inventory Agent detect low-stock conditions.
7. Watch the Inventory Agent hand over a replenishment request to the Procurement Agent.
8. Watch the Procurement Agent identify suppliers and request quotations.
9. Watch the Procurement Agent compare supplier quotations.
10. Review and approve a recommended purchase.
11. Create a purchase order in Zoho Inventory.
12. Simulate goods receipt and update inventory.
13. Watch the inventory replenishment cycle continue.

The entire experience should be visible through a clean, modern dashboard.

---

# 2. Product Scope

Build the following core components:

1. Inventory Agent
2. Procurement Agent
3. Deterministic Workflow Engine
4. Consumption Simulator
5. Supplier Directory
6. Supplier Quotation Engine
7. Human Approval Workflow
8. Zoho Inventory Integration
9. Agent Activity and Audit Timeline

Do not build a complete ERP, accounting system, warehouse management system or sales management platform.

The purpose is to demonstrate agent coordination and integration with external business systems.

## 2.1 Inventory Agent

The Inventory Agent monitors stock levels and determines when products need replenishment.

### Responsibilities

- Retrieve inventory items from the connected inventory system.
- Monitor available stock quantities.
- Read configured reorder thresholds.
- Read target stock levels.
- Detect products that have reached or fallen below their reorder thresholds.
- Calculate recommended replenishment quantities.
- Generate replenishment requests.
- Hand replenishment requests to the Procurement Agent.
- Monitor stock updates after goods are received.

### Inventory data

Each inventory item should have the following normalized fields:

- id
- external_item_id
- external_system
- name
- sku
- description
- unit
- available_quantity
- reorder_point
- target_stock_level
- preferred_supplier_id (optional)
- unit_cost (optional)
- currency
- last_synced_at

The application should maintain its own normalized product representation for workflow processing, but Zoho remains the authoritative inventory source when connected.

### Replenishment calculation

Use deterministic calculations.

Formula:

Replenishment Quantity = Target Stock Level - Available Quantity

Example:

- Product: Cement
- Current stock: 40 bags
- Reorder point: 40 bags
- Target stock: 120 bags
- Recommended replenishment: 80 bags

The agent must only generate a replenishment request when:

Available Quantity <= Reorder Point

Do not allow the AI model to invent stock figures or independently determine the final purchasing quantity.

The Inventory Agent can use AI to explain why replenishment is necessary, but calculations must be performed by application logic.

### Duplicate prevention

The Inventory Agent must not generate repeated replenishment requests for the same product while an active replenishment request already exists.

An active request should prevent duplicate requests until it is completed, cancelled or explicitly reopened.

---

## 2.2 Procurement Agent

The Procurement Agent receives replenishment requests from the Inventory Agent and coordinates purchasing.

### Responsibilities

- Receive replenishment requests.
- Identify suitable suppliers.
- Check supplier availability.
- Request quotations from suppliers.
- Collect supplier quotations.
- Compare supplier prices, quantities and delivery times.
- Recommend the most suitable supplier.
- Generate a proposed purchase order.
- Request human approval.
- Create the purchase order in Zoho Inventory after approval.
- Monitor the purchase order until goods are received.

### Supplier information

Create a local supplier directory for the demonstration.

Each supplier should have:

- id
- name
- contact_email
- phone_number
- location
- products_supplied
- available_products
- unit_prices
- available_quantities
- delivery_days
- currency
- supplier_status

### Demo suppliers

Create at least three simulated suppliers.

Example:

| Supplier | Unit price | Available quantity | Delivery |
|---|---:|---:|---:|
| Supplier A | GHS 95 | 100 bags | 3 days |
| Supplier B | GHS 90 | 120 bags | 5 days |
| Supplier C | GHS 98 | 200 bags | 2 days |

These are fictional demonstration values. Clearly label all simulated supplier data.

### Quotation process

When a replenishment request is received:

1. Identify suppliers that supply the required product.
2. Check whether they can fulfil the requested quantity.
3. Generate simulated RFQs.
4. Generate supplier quotation responses using the predefined supplier data.
5. Store the quotations.
6. Compare the quotations.
7. Recommend a supplier.

For the MVP, supplier RFQs and responses can be simulated. Do not send real emails or claim to have contacted actual suppliers.

### Supplier comparison

Use deterministic comparison logic.

Evaluate:

- Unit price
- Total purchase cost
- Available quantity
- Delivery time
- Whether the supplier can fulfil the entire requested quantity

The system should show a comparison table and explain the recommended supplier.

Allow the recommendation strategy to be configurable, for example:

- Lowest total price
- Fastest delivery
- Best overall value

For the default strategy, use a transparent weighted score.

An example scoring model:

- Price: 50%
- Delivery time: 30%
- Quantity availability: 20%

Only evaluate suppliers capable of fulfilling the requested quantity. If no supplier can fulfil the full quantity, show partial fulfilment options or indicate that no suitable supplier was found.

The AI can explain the recommendation in natural language, but the actual ranking must be calculated deterministically.

---

# 3. Consumption Simulator

The Consumption Simulator is a deterministic component that simulates inventory consumption.

It represents activities such as customer orders, production usage or internal business consumption.

It is not an AI agent.

### Responsibilities

- Select an inventory item.
- Simulate a consumption event.
- Reduce available inventory.
- Record the consumption event.
- Trigger inventory synchronization.
- Allow the Inventory Agent to evaluate the new stock level.

### Example

Starting inventory: 100 bags of cement.

Simulation:

| Event | Quantity consumed | Remaining stock |
|---|---:|---:|
| Initial stock | - | 100 |
| Consumption 1 | 15 | 85 |
| Consumption 2 | 15 | 70 |
| Consumption 3 | 15 | 55 |
| Consumption 4 | 15 | 40 |

When the quantity reaches 40 bags and the reorder point is 40, the Inventory Agent should detect the replenishment requirement.

### Simulator controls

Provide:

- Start simulation
- Pause simulation
- Resume simulation
- Reset simulation
- Consume once
- Configure consumption quantity
- Configure consumption interval
- Select product to consume

For the first version, consumption can be triggered manually or run at a configurable interval.

Use server-side scheduling or controlled application logic rather than relying solely on a browser timer.

### Important integration rule

When Zoho Inventory is connected, do not silently modify actual stock to simulate consumption.

Implement two clearly separated modes:

**Demo mode**

- Maintain a local simulated inventory balance.
- Apply consumption events to the simulated balance.
- Clearly label all changes as simulated.
- Do not modify the connected Zoho account's real stock.

**Connected mode**

- Read real inventory from Zoho.
- Do not consume or alter real stock unless an explicitly authorized test action is implemented.
- Use actual purchase-order creation only after approval.
- Goods receipt should be separately confirmed before any stock adjustment is made.

The user must always know whether they are looking at simulated or live data.

---

# 4. Agent Coordination and Workflow Engine

The application must have a deterministic workflow engine that coordinates the agents.

Do not allow agents to independently execute uncontrolled actions.

The workflow engine should manage state transitions, validation, retries, permissions and approvals.

### Main workflow

Consumption Event
→ Inventory Evaluation
→ Replenishment Request
→ Procurement Agent Handoff
→ Supplier Discovery
→ RFQ Generation
→ Quotation Collection
→ Quotation Comparison
→ Supplier Recommendation
→ Human Approval
→ Purchase Order Creation
→ Goods Receipt
→ Inventory Update
→ Continuous Monitoring

### Workflow states

Use explicit workflow statuses:

- idle
- monitoring
- low_stock_detected
- replenishment_requested
- sourcing_suppliers
- rfqs_generated
- quotations_received
- evaluating_quotations
- awaiting_approval
- approved
- rejected
- purchase_order_created
- awaiting_goods_receipt
- goods_received
- inventory_updated
- completed
- failed
- cancelled

Every workflow transition must be persisted.

The frontend should display the current workflow status.

### Agent handoff

The Inventory Agent should not directly invoke purchasing actions.

It should create a structured replenishment request and pass it to the workflow engine.

The workflow engine then assigns the request to the Procurement Agent.

Example replenishment request:

{
  "product_id": "product_001",
  "product_name": "Cement",
  "sku": "CEM-001",
  "current_quantity": 40,
  "reorder_point": 40,
  "target_quantity": 120,
  "recommended_purchase_quantity": 80,
  "unit": "bags",
  "source": "inventory_agent",
  "status": "pending_procurement"
}

Use validated schemas for all agent inputs and outputs.

---

# 5. Human Approval Workflow

Human approval is mandatory before purchasing.

The Procurement Agent must never create an approved or submitted purchase order without authorization.

### Approval screen

Display:

- Product name
- Requested quantity
- Recommended supplier
- Unit price
- Total purchase amount
- Delivery estimate
- Other supplier quotations
- Procurement Agent's recommendation
- Reason for recommendation

Provide actions:

- Approve purchase
- Reject purchase
- Request changes

### Approval rules

When the user approves:

1. Record the approver.
2. Record the approval timestamp.
3. Validate the purchase request again.
4. Create a purchase order in Zoho Inventory, if connected and configured.
5. Save the external purchase order ID.
6. Update workflow status.
7. Display the result in the activity timeline.

When rejected:

1. Record the rejection.
2. Record the reason if supplied.
3. Update the workflow.
4. Do not create a purchase order.

Use idempotency keys to prevent duplicate purchase orders if a request is retried.

---

# 6. Zoho Inventory Integration

Zoho Inventory should be the first external inventory integration.

The architecture must allow other inventory and ERP connectors to be added later.

### Integration requirements

Implement OAuth 2.0 authentication using Zoho's official API documentation.

The application should support:

- Connect Zoho Inventory
- OAuth authorization
- Secure token storage
- Token refresh
- Disconnect Zoho
- Retrieve organizations
- Retrieve inventory items
- Retrieve stock quantities
- Retrieve suppliers/vendors where available
- Create draft purchase orders
- Retrieve purchase orders
- Retrieve purchase order status
- Support goods-receipt operations where supported by the account and API

Before implementing an endpoint, consult the official Zoho Inventory API documentation and verify the actual endpoint, scopes, request structure and response structure.

Do not invent endpoints or assume that a particular operation is supported by every Zoho plan.

### Authentication and security

- Never expose client secrets in the frontend.
- Store OAuth tokens securely on the backend.
- Encrypt sensitive credentials at rest where supported.
- Use least-privilege OAuth scopes.
- Implement token refresh.
- Handle expired and revoked tokens.
- Support secure disconnection and token revocation where supported.
- Never log access tokens or refresh tokens.

### Data synchronization

Implement:

- Initial inventory import
- Manual synchronization
- Periodic synchronization if practical
- Last synchronization timestamp
- Synchronization status
- Error reporting
- Retry mechanism

Use Zoho's API limits responsibly.

### Purchase order behaviour

For the first version, create a draft purchase order after approval wherever the API supports that workflow.

Do not automatically mark goods as received.

Do not automatically increase actual stock merely because a purchase order was created.

Goods receipt must be a separate confirmation process.

### Connector abstraction

Do not couple the Procurement Agent or Inventory Agent directly to Zoho API code.

Create a connector interface similar to:

interface InventoryConnector {
  connect(): Promise<ConnectionResult>;
  disconnect(): Promise<void>;
  getItems(): Promise<InventoryItem[]>;
  getItem(itemId: string): Promise<InventoryItem>;
  getVendors(): Promise<Vendor[]>;
  createPurchaseOrder(
    request: PurchaseOrderRequest
  ): Promise<PurchaseOrderResult>;
  getPurchaseOrder(
    purchaseOrderId: string
  ): Promise<PurchaseOrder>;
  syncInventory(): Promise<SyncResult>;
}

Adapt this interface to the actual capabilities of the external provider.

The Zoho adapter should implement the supported operations.

Design the interface so future connectors can support Odoo, ERPNext and other inventory or ERP platforms without rewriting the business logic.

---

# 7. AI Agent Implementation

Use AI where it provides meaningful value.

Do not use AI for calculations that can be performed reliably with deterministic code.

### Inventory Agent AI responsibilities

- Explain why a product requires replenishment.
- Summarize inventory conditions.
- Explain replenishment recommendations.
- Answer questions about inventory status using retrieved business data.

Example:

"Why are we replenishing cement?"

Expected response:

"Cement has reached its configured reorder point of 40 bags. The target stock level is 120 bags, so an additional 80 bags are recommended."

### Procurement Agent AI responsibilities

- Explain supplier recommendations.
- Summarize quotation differences.
- Answer questions about supplier quotations.
- Explain purchasing trade-offs.
- Produce natural-language procurement summaries.

Example:

"Why did you recommend Supplier B?"

Expected response:

"Supplier B offers the lowest total cost and has sufficient quantity to fulfil the entire request. Supplier C delivers faster, but at a higher price."

The agent must use actual stored quotation data.

### Function calling

Use structured tools for agent actions.

Potential tools:

Inventory Agent:
- get_inventory_items
- get_inventory_item
- check_stock_level
- calculate_replenishment_quantity
- create_replenishment_request
- get_inventory_history

Procurement Agent:
- get_suppliers_for_product
- generate_rfq
- get_supplier_quotations
- compare_quotations
- recommend_supplier
- create_purchase_order_draft
- get_purchase_order_status

The AI must not be able to bypass authorization checks.

Every tool must validate inputs and permissions.

If the AI provider is unavailable, the deterministic workflow should still work. AI-generated explanations can be marked unavailable without blocking core purchasing operations.

---

# 8. User Interface and Screens

Build a modern, professional SaaS interface.

The experience should make it immediately clear that this is an AI agent platform coordinating business operations.

Use a clean dashboard with a sidebar navigation.

### Main navigation

1. Dashboard
2. Inventory
3. Procurement
4. Suppliers
5. Agent Activity
6. Integrations
7. Settings

## 8.1 Dashboard

Show:

- Total products monitored
- Products below reorder level
- Active replenishment requests
- Pending purchase approvals
- Active procurement workflows
- Completed purchase orders
- Inventory synchronization status

Include:

- Inventory health overview
- Recent agent activities
- Current replenishment workflows
- Pending approvals
- Consumption simulator controls

## 8.2 Inventory screen

Display:

- Product name
- SKU
- Available quantity
- Unit
- Reorder point
- Target stock
- Stock status
- Connected system
- Last synchronized time

Stock status:

- Healthy
- Low stock
- Out of stock
- Replenishment pending

Allow the user to configure reorder points and target stock levels.

Clearly identify whether data is live from Zoho or simulated.

## 8.3 Procurement screen

Display:

- Replenishment request
- Product
- Requested quantity
- Supplier
- Quotation status
- Recommended supplier
- Estimated cost
- Workflow status

Allow users to open a request and view the supplier comparison.

## 8.4 Suppliers screen

Display simulated suppliers with:

- Supplier name
- Products supplied
- Location
- Unit prices
- Available quantities
- Delivery times
- Supplier status

Clearly label simulated suppliers.

## 8.5 Agent Activity screen

This is one of the most important screens.

Create a real-time or near-real-time event timeline showing what the agents are doing.

Example:

10:00:01 — Consumption Simulator consumed 15 bags of cement.

10:00:02 — Inventory Agent detected that cement reached its reorder point.

10:00:03 — Inventory Agent created replenishment request for 80 bags.

10:00:04 — Workflow Engine assigned request to Procurement Agent.

10:00:05 — Procurement Agent identified three suitable suppliers.

10:00:07 — Three simulated quotations were received.

10:00:08 — Procurement Agent completed quotation comparison.

10:00:09 — Supplier B recommended.

10:00:10 — Purchase approval requested.

The timeline must reflect actual persisted events, not hardcoded animations or fabricated activity.

## 8.6 Integrations screen

Show:

- Zoho Inventory
- Connection status
- Connected organization
- Last synchronization
- Connect button
- Sync now button
- Disconnect button

Future integrations can appear as "Coming soon", without suggesting they are already available.

## 8.7 Workflow details

Each replenishment workflow should have a detail page showing:

- Product information
- Initial stock
- Consumption events
- Replenishment calculation
- Supplier discovery
- Quotations
- Supplier recommendation
- Approval history
- Purchase order
- Goods receipt
- Final stock status

---

# 9. Technical Architecture

Use the existing project setup where possible. Inspect the repository before making changes.

Preferred initial stack:

### Frontend
- React
- TypeScript
- Vite
- Modern responsive UI

### Backend
- AWS Amplify Gen 2
- Amplify Data for application data
- Amplify Functions for backend operations
- Cognito authentication if user authentication is needed

### External integration
- Zoho Inventory REST API
- OAuth 2.0

### AI
- Amazon Bedrock or a configurable AI provider
- Structured outputs and function calling

### Persistence

Persist:

- Connected integrations
- Normalized inventory items
- Replenishment requests
- Suppliers
- RFQs
- Supplier quotations
- Purchase orders
- Workflow states
- Approval records
- Agent events
- Consumption events

Use a consistent tenant or organization ownership model. Do not allow one organization's records or credentials to be accessed by another.

### Architecture separation

Separate the application into these logical modules:

- inventory/
- agents/inventory-agent/
- agents/procurement-agent/
- procurement/
- suppliers/
- integrations/
- integrations/zoho/
- workflows/
- simulation/
- approvals/
- audit/
- shared/

The exact folder structure can follow the existing repository conventions.

Keep business logic independent from UI components and external API clients.

---

# 10. Suggested Data Models

Use these as starting models. Adjust relationships and types to the actual Amplify Data schema.

### Organization
- id
- name
- createdAt

### Integration
- id
- organizationId
- provider
- externalOrganizationId
- connectionStatus
- encryptedCredentialsReference
- lastSyncedAt
- createdAt
- updatedAt

### InventoryItem
- id
- organizationId
- integrationId
- externalItemId
- name
- sku
- unit
- availableQuantity
- reorderPoint
- targetStockLevel
- currency
- lastSyncedAt

### Supplier
- id
- organizationId
- name
- email
- phone
- location
- products
- isSimulated
- status

### ReplenishmentRequest
- id
- organizationId
- inventoryItemId
- currentQuantity
- reorderPoint
- targetStockLevel
- recommendedQuantity
- status
- source
- createdAt

### RFQ
- id
- replenishmentRequestId
- supplierId
- requestedQuantity
- status
- createdAt

### SupplierQuotation
- id
- rfqId
- supplierId
- unitPrice
- totalPrice
- availableQuantity
- deliveryDays
- currency
- status
- isSimulated
- createdAt

### PurchaseOrder
- id
- organizationId
- replenishmentRequestId
- supplierId
- externalPurchaseOrderId
- quantity
- unitPrice
- totalAmount
- currency
- status
- approvalStatus
- createdAt

### Approval
- id
- purchaseOrderId
- approverId
- decision
- reason
- approvedAt

### ConsumptionEvent
- id
- organizationId
- inventoryItemId
- quantityConsumed
- previousQuantity
- resultingQuantity
- simulationId
- createdAt

### AgentEvent
- id
- organizationId
- workflowId
- agentName
- eventType
- message
- metadata
- status
- createdAt

### Workflow
- id
- organizationId
- replenishmentRequestId
- currentState
- status
- startedAt
- completedAt
- lastError

Ensure appropriate indexes, relationships, access rules, validation and tenant isolation.

Do not store sensitive OAuth credentials directly in ordinary application records.

---

# 11. Workflow Example: Cement Replenishment

Implement this exact demonstration scenario.

### Initial setup

Product: Cement

SKU: CEM-001

Starting stock: 100 bags

Reorder point: 40 bags

Target stock: 120 bags

Consumption per event: 15 bags

### Simulation

Event 1:
- Consume 15 bags.
- Stock becomes 85.
- Inventory Agent evaluates stock.
- No replenishment required.

Event 2:
- Consume 15 bags.
- Stock becomes 70.
- Inventory Agent evaluates stock.
- No replenishment required.

Event 3:
- Consume 15 bags.
- Stock becomes 55.
- Inventory Agent evaluates stock.
- No replenishment required.

Event 4:
- Consume 15 bags.
- Stock becomes 40.
- Inventory Agent detects the reorder threshold.
- Replenishment request for 80 bags is created.

### Procurement

Procurement Agent receives the request.

It identifies three simulated suppliers and collects quotations.

Supplier A:
- Price: GHS 95 per bag
- Available: 100 bags
- Delivery: 3 days

Supplier B:
- Price: GHS 90 per bag
- Available: 120 bags
- Delivery: 5 days

Supplier C:
- Price: GHS 98 per bag
- Available: 200 bags
- Delivery: 2 days

The system compares the quotations and recommends a supplier using the configured evaluation strategy.

### Approval

The user reviews the quotations and approves the recommended purchase.

The application creates a draft purchase order in Zoho Inventory if connected.

If the application is in simulation-only mode, create a clearly labelled simulated purchase order instead.

### Goods receipt

The user confirms receipt of the goods.

In simulation mode:
- Add the received quantity to simulated stock.
- Update the workflow.
- Record the goods receipt event.

In live Zoho mode:
- Use the appropriate supported Zoho purchase-receive or inventory update operation.
- Confirm success before reporting that stock has been updated.
- Never assume a purchase order alone increases stock.

Expected final stock:

40 + 80 = 120 bags.

The replenishment workflow should be marked completed.

The Consumption Simulator can then resume to demonstrate another cycle.

---

# 12. Reliability, Safety and Error Handling

The following rules are mandatory:

1. Never purchase without human approval.
2. Never create duplicate purchase orders for the same approved request.
3. Never invent supplier quotations in live mode.
4. Clearly distinguish simulated suppliers from real suppliers.
5. Clearly distinguish simulated inventory from live Zoho inventory.
6. Do not modify live inventory through the Consumption Simulator.
7. Do not mark goods as received automatically when a purchase order is created.
8. Validate stock quantities and purchasing calculations.
9. Persist workflow state after every important transition.
10. Record agent actions and failures in the activity timeline.
11. Implement retries for temporary API errors.
12. Handle OAuth expiry and API rate limits.
13. Never expose credentials in logs or frontend code.
14. Do not let an AI response directly bypass the workflow engine.
15. Ensure that failed operations can be retried safely.

If Zoho is unavailable, the user should still be able to run the full simulation using local demo data.

---

# 13. Testing Requirements

Write automated tests for the core business logic.

### Inventory Agent tests

- Stock above reorder point does not create a replenishment request.
- Stock equal to reorder point creates a replenishment request.
- Stock below reorder point creates a replenishment request.
- Replenishment quantity is calculated correctly.
- Duplicate active replenishment requests are prevented.

### Procurement Agent tests

- Suppliers that do not supply the requested product are excluded.
- Suppliers without sufficient stock are handled correctly.
- Quotations are generated and stored.
- Supplier ranking is deterministic.
- Recommended supplier is correctly identified.
- Purchase order creation is blocked without approval.

### Workflow tests

- Inventory handoff to Procurement works.
- Workflow state transitions are valid.
- Rejected purchases do not create purchase orders.
- Approved purchases create one purchase order.
- Retried requests do not create duplicates.
- Goods receipt completes the workflow.

### Integration tests

- Zoho OAuth connection.
- Inventory import.
- Inventory synchronization.
- Purchase order creation.
- API error handling.
- Token refresh.

Use mocked Zoho API responses for automated tests. Do not require a live Zoho account for every test.

---

# 14. Implementation Phases

Build in the following order.

## Phase 1: Application foundation

- Inspect the existing repository.
- Set up or reuse the React and TypeScript frontend.
- Set up the AWS Amplify backend.
- Create the data models.
- Implement the dashboard and navigation.
- Implement demo mode.

Deliverable: An application that runs locally and displays sample inventory data.

## Phase 2: Inventory Agent and Consumption Simulator

- Implement inventory monitoring.
- Implement reorder-point configuration.
- Implement replenishment calculations.
- Implement consumption simulation.
- Implement inventory agent events.
- Implement duplicate request prevention.

Deliverable: Consuming stock automatically triggers a replenishment request.

## Phase 3: Procurement Agent

- Implement supplier directory.
- Implement supplier matching.
- Implement simulated RFQs.
- Implement quotation generation.
- Implement deterministic quotation comparison.
- Implement supplier recommendation.
- Implement purchase approval.

Deliverable: An inventory replenishment request can flow through supplier sourcing and approval.

## Phase 4: Zoho Inventory integration

- Implement OAuth.
- Connect a Zoho organization.
- Import inventory items.
- Synchronize stock.
- Create draft purchase orders after approval.
- Implement connection and synchronization status.

Deliverable: The application can read inventory and create approved purchase orders in Zoho Inventory.

## Phase 5: Goods receipt and complete workflow

- Implement goods receipt confirmation.
- Implement simulated and live receipt handling separately.
- Update inventory.
- Complete the workflow.
- Allow the next consumption cycle.

Deliverable: A complete replenishment cycle works from consumption to purchase to replenishment.

## Phase 6: Polish and demonstration

- Improve dashboard visuals.
- Improve activity timeline.
- Add loading and error states.
- Add clear simulation/live indicators.
- Add demo reset.
- Add sample suppliers and products.
- Test the entire workflow from beginning to end.

Deliverable: A stable, repeatable demonstration.

---

# 15. Acceptance Criteria

The project is considered successful when all the following are true:

1. The user can open the application and access a demo environment.
2. The user can see sample inventory products.
3. The user can configure reorder points and target quantities.
4. The Consumption Simulator can reduce stock.
5. The Inventory Agent detects low-stock conditions.
6. The Inventory Agent creates a structured replenishment request.
7. The Procurement Agent receives the request.
8. The Procurement Agent finds suitable suppliers.
9. The system generates simulated supplier quotations.
10. The system compares quotations using deterministic calculations.
11. The Procurement Agent recommends a supplier.
12. The user can approve or reject the proposed purchase.
13. The system prevents purchasing without approval.
14. The application can create a draft purchase order in Zoho when connected.
15. Goods receipt is a separate operation.
16. The application updates stock after confirmed receipt.
17. The activity timeline shows all important workflow events.
18. The user can reset and replay the demonstration.
19. The complete simulation works without a live Zoho connection.
20. The application clearly distinguishes simulated data from live external data.

---

# 16. Instructions to the Coding Agent

Before writing code:

1. Inspect the current repository and understand the existing project structure.
2. Identify the existing framework, dependencies, backend setup and AWS configuration.
3. Reuse existing infrastructure where appropriate.
4. Do not replace working project components without a clear reason.
5. Present a short implementation plan and identify any blockers before major changes.

During development:

- Build incrementally.
- Keep business logic separate from frontend components.
- Use TypeScript types and validated schemas.
- Use deterministic business calculations.
- Use structured AI tool calls rather than unrestricted model-generated actions.
- Implement the demo workflow before attempting the complete Zoho integration.
- Consult official Zoho API documentation for all integration operations.
- Add tests as each component is implemented.
- Do not hardcode fake successful API responses in live integration mode.
- Do not present simulated supplier activity as real-world communication.

At the end of each implementation phase:

- Explain what was implemented.
- List files and components created.
- Report tests run and their results.
- Identify incomplete functionality.
- Provide exact commands to run the application.
- Explain how to test the implemented functionality.

Do not stop after creating static screens or a UI mockup.

The objective is a functional prototype with real workflow logic, persisted state, agent coordination, a working simulation and a Zoho Inventory connector.

## Final Product Vision

Build a small but convincing demonstration of how autonomous business agents can coordinate across existing business systems.

The Inventory Agent continuously monitors business resources.

The Procurement Agent takes action when replenishment is required.

The Workflow Engine coordinates the agents and enforces business rules.

External ERP integrations provide the underlying business data and receive approved transactions.

The ultimate demonstration should show a business process completing with minimal manual intervention while keeping the business owner in control of purchasing decisions.

**The central demonstration: Inventory gets consumed → Inventory Agent detects the shortage → Procurement Agent sources suppliers → Human approves → Purchase order is created → Goods are received → Inventory is replenished → The cycle continues.**