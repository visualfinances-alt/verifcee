// backend/stripe.js
const Stripe = require("stripe");
const { Users } = require("./db");

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const PLANS = {
  basic: { price: process.env.STRIPE_PRICE_BASIC, limit: 20, name: "Basic" },
  pro:   { price: process.env.STRIPE_PRICE_PRO,   limit: 100, name: "Pro" },
};

async function createCheckoutSession(user, planKey) {
  const plan = PLANS[planKey];
  if (!plan) throw new Error("Plan inconnu : " + planKey);

  let customerId = user.stripe_customer_id;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      metadata: { user_id: user.id },
    });
    customerId = customer.id;
  }

  const session = await stripe.checkout.sessions.create({
    customer:   customerId,
    mode:       "subscription",
    line_items: [{ price: plan.price, quantity: 1 }],
    success_url: `${process.env.APP_URL}/dashboard.html?checkout=success`,
    cancel_url:  `${process.env.APP_URL}/#pricing`,
    metadata:    { user_id: user.id, plan: planKey },
    subscription_data: {
      metadata: { user_id: user.id, plan: planKey },
    },
    allow_promotion_codes: true,
  });

  return { url: session.url };
}

async function createPortalSession(user) {
  if (!user.stripe_customer_id) {
    throw new Error("Aucun abonnement actif.");
  }
  const session = await stripe.billingPortal.sessions.create({
    customer:   user.stripe_customer_id,
    return_url: `${process.env.APP_URL}/dashboard.html`,
  });
  return { url: session.url };
}

async function handleWebhook(rawBody, signature) {
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    throw new Error(`Webhook invalide : ${err.message}`);
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      const userId  = session.metadata?.user_id;
      const planKey = session.metadata?.plan;
      if (userId && planKey && PLANS[planKey]) {
        Users.updatePlan(userId, planKey, session.customer, session.subscription);
      }
      break;
    }
    case "invoice.paid": {
      const invoice = event.data.object;
      const sub     = await stripe.subscriptions.retrieve(invoice.subscription);
      const userId  = sub.metadata?.user_id;
      if (userId) {
        const user    = Users.findById(userId);
        const planKey = sub.metadata?.plan || user?.plan;
        if (user && planKey) {
          Users.updatePlan(userId, planKey, invoice.customer, invoice.subscription);
        }
      }
      break;
    }
    case "customer.subscription.deleted": {
      Users.downgradeToFree(event.data.object.id);
      break;
    }
  }

  return { received: true };
}

module.exports = { createCheckoutSession, createPortalSession, handleWebhook };