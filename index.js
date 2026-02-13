export default {
	async fetch(request, env, ctx) {
	  // CORS Configuration
	  const origin = request.headers.get('Origin');
	  const originDomain = origin ? origin.replace(/^https?:\/\//i, "") : null;
	  const allowedOrigins = ['https://wileyk.com', 'http://localhost:4200','http://127.0.0.1:8787'];
	  const isAllowedOrigin = allowedOrigins.includes(origin);
  
	  const corsHeaders = {
		'Access-Control-Allow-Origin': isAllowedOrigin ? origin : 'null',
//		'Access-Control-Allow-Origin': '*', // Allow all origins for testing; change to specific origins in production
		'Access-Control-Allow-Methods': 'POST, OPTIONS',
		'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
	  };
  
	  // Handle OPTIONS preflight request
	  if (request.method === 'OPTIONS') {
		return new Response(null, { status: 204, headers: corsHeaders });
	  }
  
	  // Only allow POST requests
	  if (request.method !== 'POST') {
		return new Response(
		  JSON.stringify({ error: 'Method not allowed', allowedMethods: ['POST'] }),
		  { status: 405, headers: corsHeaders }
		);
	  }
  
	  try {
		// API Key Validation
		const apiKey = request.headers.get('X-API-Key');
		if (!apiKey || apiKey !== env.API_KEY) {
		  return new Response(
			JSON.stringify({ error: 'Unauthorized', message: 'Invalid API key' }),
			{ status: 401, headers: corsHeaders }
		  );
		}
  
    	let rateLimitHeaders = {}
		// Rate Limiting Implementation
		// Only apply rate limiting if RATE_LIMIT_KV is configured  
		if (env.RATE_LIMIT_KV) {
		  const clientIP = request.headers.get('CF-Connecting-IP') || 
							request.headers.get('X-Forwarded-For') || 
							'unknown';
		  const rateLimitKey = `rate_limit:${clientIP}`;
		  const windowMs = Number(env.RATE_LIMIT_WINDOW) || 15 * 60 * 1000; // 15 minutes
		  // const windowMs = 15 * 60 * 1000; // 15 minutes
		  const maxRequests = Number(env.RATE_LIMIT_MAX_REQUESTS) || 5;
		  // const maxRequests = 50;
		  const currentTime = Date.now();
		  // console.log({position:"rate_limit", windowMs: windowMs, maxRequests: maxRequests});

			let requestCount = 1;
			let windowStart = currentTime;
		  // Retrieve existing rate limit data for this IP, if any
		  const rateLimitData = await env.RATE_LIMIT_KV.get(rateLimitKey);
		  
		  if (rateLimitData) {
			// desstructure count and windowStart from stored data, but assign windowStart to storedWindowStart to avoid confusion with the new windowStart variable
			const { count, windowStart: storedWindowStart } = JSON.parse(rateLimitData);
			const timeSinceWindowStart = currentTime - storedWindowStart;
  
			// If we're still within the same window, increment the count. 
			if (timeSinceWindowStart < windowMs) {
			  requestCount = count + 1;
			  windowStart = storedWindowStart;
  
			  // If the request count exceeds the limit: 
			  // return a 429 Too Many Requests response with appropriate headers
			  if (requestCount > maxRequests) {			    
				const remainingMinutes = Math.ceil((windowMs - timeSinceWindowStart) / 60000);
				// console.log({position:"max requests exceeded", windowMs: windowMs, windowStart: windowStart, timeSinceWindowStart: timeSinceWindowStart, remainingMinutes: remainingMinutes});
				return new Response(
				  JSON.stringify({
					error: 'Rate limit exceeded',
					message: `Too many requests. Please try again in ${remainingMinutes} minute(s).`,
					retryAfter: remainingMinutes,
				  }),
				  {
					status: 429,
					headers: {
					  ...corsHeaders,
					  'Retry-After': Math.ceil((windowMs - timeSinceWindowStart) / 1000).toString(),
					  'X-RateLimit-Limit': maxRequests.toString(),
					  'X-RateLimit-Remaining': '0',
					  'X-RateLimit-Reset': new Date(windowStart + windowMs).toISOString(),
					},
				  }
				);
			  }
			}
		  } // end if (rateLimitData)
  
		  // Update rate limit in KV
		  await env.RATE_LIMIT_KV.put(
			rateLimitKey,
			JSON.stringify({ count: requestCount, windowStart }),
			{ expirationTtl: Math.ceil(windowMs / 1000) }
		  );
		  // console.log({position:"Sending rate limit headers", windowMs: windowMs, windowStart: windowStart});

		  let rateLimitHeaders = {
			'X-RateLimit-Limit': maxRequests.toString(),
			'X-RateLimit-Remaining': (maxRequests - requestCount).toString(),
			'X-RateLimit-Reset': new Date(windowStart + windowMs).toISOString(),
			};
		} else {
		  console.warn('RATE_LIMIT_KV not configured. Rate limiting is disabled.');
		  let rateLimitHeaders = {};
		} // end if (env.RATE_LIMIT_KV)  
  
		// Request Body Processing
		let data;
		try {
		  data = await request.json();
		} catch (e) {
		  return new Response(
			JSON.stringify({ error: 'Invalid JSON payload' }),
			{ status: 400, headers: { ...corsHeaders, ...rateLimitHeaders } }
		  );
		}
    
      // 1. Verify ReCaptcha Token with Google
      // You must set RECAPTCHA_SECRET in your Cloudflare Worker Settings (Variables)
      const verifyUrl = "https://www.google.com/recaptcha/api/siteverify";
      const formData = new FormData();
      formData.append("secret", env.RECAPTCHA_SECRET);
      formData.append("response", data.token);
		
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

	  // Validation Utilities
		const escapeHtml = (str) => {
			const map = {
				'&': '&amp;',
				'<': '&lt;',
				'>': '&gt;',
				'"': '&quot;',
				"'": '&#039;'
			};
			return str.toString().replace(/[&<>"']/g, (char) => map[char]).trim();
		};
		// these email and phone validations aren't worthwhile
		// const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email?.trim() || '');
		// const isValidPhone = (phone) => !phone || /^[\d\s+\-()]{6,20}$/.test(phone);
		const sanitize = (val) => (val ? val.toString().trim() : '');
		const validateLength = (field, value, min, max = 1000) => {
		  value = sanitize(value);
		  if (!value) return `${field} is required`;
		  if (value.length < min) return `${field} must be at least ${min} characters`;
		  if (value.length > max) return `${field} must be less than ${max} characters`;
		  return null;
		};
  
		const errors = [];
		let notificationContent = '';
		
		const name = escapeHtml(data.name);
		const email = escapeHtml(data.email);
		const phone = escapeHtml(data.phone);
		const subject = escapeHtml(data.subject);
		const messageBody = escapeHtml(data.messageBody);

		// const nameError = validateLength('Name', name, 2);
		// if (nameError) errors.push(nameError);
	 	// if (!isValidEmail(email)) errors.push('Invalid email address');
		// if (!isValidPhone(phone)) errors.push('Invalid phone number format');
		// const subjectError = validateLength('Subject', subject, 3);
		// if (subjectError) errors.push(subjectError);
		const messageError = validateLength('Message', messageBody, 5);
		if (messageError) errors.push(messageError);

		// Return validation errors if any
		if (errors.length > 0) {
		  return new Response(
			JSON.stringify({ error: 'Validation failed', details: errors }),
			{ status: 422, headers: { ...corsHeaders, ...rateLimitHeaders } }
		  );
		}

		notificationContent = `<p>
		Name: ${name}<br>
		Email: ${email}<br>
		Phone: ${phone}<br>
		Subject: ${subject}<br>
		<b>Message:</b> <br>
		${messageBody}</p>
		<p>Origin: ${escapeHtml(originDomain)}</p>
		`;

		// 1. fallback to 'Contact Form' only if null/undefined, but allow empty string if explicitly set
		let rawPrefix = env.SUBJECT_PREFIX.trim() ?? 'Contact Form';
		// allow 'none' to explicitly disable the prefix
		if (rawPrefix.toLowerCase() === 'none') rawPrefix = ''; 
		// 2. trim and clean up the rawPrefix, but if it results in an empty string, use an empty string instead of the default 'Contact Form'
		let subjectPrefix = (rawPrefix ? `${rawPrefix.toString().trim().replace(/-+$/, "").trim()} - ` : "");

		let fromEmail = env.FROM_EMAIL || '';
    	let fromName = env.FROM_NAME || `${originDomain} Contact Form`;

		const headers = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.MAILTRAP_TOKEN}`,
        };
        const notificationPayload = {
            from: { email: fromEmail, name: fromName },
            to: [{ email: fromEmail }],
            subject: `${subjectPrefix}${subject}`,
            html: notificationContent,
        };
        const notificationRes = await 
            fetch('https://send.api.mailtrap.io/api/send', {
                method: 'POST',
                headers,
                body: JSON.stringify(notificationPayload),
            });

        // Handle failures
        if (!notificationRes.ok) {
            console.error('Mailtrap Notification:', await notificationRes.text());
            return new Response('Failed to send email.', {
                status: 500,
                headers: corsHeaders,
            });
        }

        // Success
        return new Response(
            JSON.stringify({
                success: true,
                message: 'Form submitted successfully and email sent!',
            }),
            {
                status: 200,
                headers: {
                    'Content-Type': 'application/json',
                    ...corsHeaders,
                },
            }
        );  
  
	  } catch (error) {
		console.error('Server error:', error);
		// let message = `error: ${error.message}; origin: ${origin}; apikey: ${apiKey}`;
		let responseMessage = `Internal server error occurred. Please try again later, or reach out via linkedin.`;
		return new Response(
		  JSON.stringify({ error: 'Internal server error', message: responseMessage }),
		  { status: 500, headers: corsHeaders }
		);
	  }
	},
  };