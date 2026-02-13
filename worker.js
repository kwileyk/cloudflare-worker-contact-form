export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "https://wileyk.com", // Or your specific domain: "https://yourwebsite.com"
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    // Handle Preflight (OPTIONS) requests for CORS
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
    }

    try {
      const { name, email, message, token } = await request.json();

      // 1. Verify ReCaptcha Token with Google
      // You must set RECAPTCHA_SECRET in your Cloudflare Worker Settings (Variables)
      const verifyUrl = "https://www.google.com/recaptcha/api/siteverify";
      const formData = new FormData();
      formData.append("secret", env.RECAPTCHA_SECRET);
      formData.append("response", token);

      const recaptchaResponse = await fetch(verifyUrl, {
        method: "POST",
        body: formData,
      });
      
      const recaptchaResult = await recaptchaResponse.json();

      if (!recaptchaResult.success || recaptchaResult.score < 0.5) {
        return new Response(JSON.stringify({ error: "Bot detected" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // 2. Handle the Message
      // Here you would typically send an email using Mailgun, SendGrid, or MailChannels.
      // Since Cloudflare Workers don't have a built-in email server, you make an API call here.
      
      // Example (Logging to console for now):
      console.log(`Received message from ${name} (${email}): ${message}`);

      // Return Success
      return new Response(JSON.stringify({ success: true, message: "Message received" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });

    } catch (err) {
      return new Response(JSON.stringify({ error: "Server Error: " + err.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  },
};