import os
import resend
from dotenv import load_dotenv

load_dotenv()

resend_api_key = os.getenv("RESEND_API_KEY")
sender_email = os.getenv("SENDER_EMAIL") or os.getenv("MY_EMAIL") or "onboarding@resend.dev"

def email_send(email, otp):
    if not resend_api_key:
        raise ValueError("creds missing in env")
    if not email:
        raise ValueError("email address missing")
    
    resend.api_key = resend_api_key
    subject = "Please verify your email"
    body = f"""
     Hello, thanks for choosing our platform.
     Enter this OTP to login: {otp}
     Happy researching!!
     """
    try:
        resend.Emails.send({
            "from": sender_email,
            "to": [email],
            "subject": subject,
            "text": body
        })
        return True
    except Exception as e:
        raise e

def send_invitation_email(email: str, invitee_name: str, business_name: str, role_name: str, invite_url: str):
    if not resend_api_key:
        print(f"[DEV LOG] Invitation email simulation for {email}: Join {business_name} as {role_name} at {invite_url}")
        return True
    
    resend.api_key = resend_api_key
    subject = f"Invitation to join {business_name} on VyomPlus"
    body = f"""Hello {invitee_name or 'there'},

You have been invited to join {business_name} on VyomPlus as a {role_name}.

Click the secure link below to accept your invitation and set up your access:
{invite_url}

This invitation link is single-use and will expire in 72 hours.

Best regards,
The VyomPlus Team
"""
    try:
        resend.Emails.send({
            "from": sender_email,
            "to": [email],
            "subject": subject,
            "text": body
        })
        return True
    except Exception as e:
        print(f"Error sending invitation email to {email}: {e}")
        # Return False or let caller handle, avoiding blocking invitation creation in dev
        return False




