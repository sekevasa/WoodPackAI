"""
Google OAuth2 authentication endpoints.
"""
import warnings
import logging
from fastapi import APIRouter, HTTPException, Depends
from fastapi.responses import RedirectResponse
from google_auth_oauthlib.flow import Flow
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
from oauthlib.oauth2.rfc6749.errors import OAuth2Error
from app.core.config import settings
from app.core.auth import create_access_token, get_current_user
from app.integrations.gmail_client import SCOPES

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

# In production, store this in Redis/DB per session
_state_store: dict = {}


@router.get("/login")
async def login():
    """Redirect to Google OAuth consent screen."""
    flow = Flow.from_client_config(
        {
            "web": {
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uris": [settings.GOOGLE_REDIRECT_URI],
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
            }
        },
        scopes=SCOPES + [
            "openid",
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
        ],
    )
    flow.redirect_uri = settings.GOOGLE_REDIRECT_URI
    auth_url, state = flow.authorization_url(
        access_type="offline",
        include_granted_scopes="true",
        prompt="consent",
    )
    _state_store[state] = True
    return {"auth_url": auth_url}


@router.get("/callback")
async def callback(code: str, state: str):
    """Handle OAuth callback, exchange code for tokens."""
    if state not in _state_store:
        raise HTTPException(400, "Invalid OAuth state")

    flow = Flow.from_client_config(
        {
            "web": {
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET,
                "redirect_uris": [settings.GOOGLE_REDIRECT_URI],
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
            }
        },
        scopes=SCOPES + [
            "openid",
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
        ],
        state=state,
    )
    flow.redirect_uri = settings.GOOGLE_REDIRECT_URI
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            flow.fetch_token(code=code)
    except OAuth2Error as e:
        logger.error("OAuth token exchange failed: %s", e)
        return RedirectResponse(
            url=f"http://localhost:3000/login?error={e.error}"
        )
    except Exception as e:
        logger.error("Unexpected OAuth error: %s", e)
        return RedirectResponse(url="http://localhost:3000/login?error=internal_error")

    credentials = flow.credentials
    try:
        id_info = id_token.verify_oauth2_token(
            credentials.id_token,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
            clock_skew_in_seconds=10,
        )
    except Exception as e:
        logger.error("ID token verification failed: %s", e)
        return RedirectResponse(url="http://localhost:3000/login?error=token_verification_failed")

    user_data = {
        "email": id_info["email"],
        "name": id_info.get("name", ""),
        "picture": id_info.get("picture", ""),
        "access_token": credentials.token,
        "refresh_token": credentials.refresh_token,
    }

    jwt_token = create_access_token(user_data)
    del _state_store[state]

    # Redirect to frontend with token
    return RedirectResponse(url=f"http://localhost:3000/auth/callback?token={jwt_token}")


@router.get("/me")
async def me(current_user: dict = Depends(get_current_user)):
    return {
        "email": current_user.get("email"),
        "name": current_user.get("name"),
        "picture": current_user.get("picture"),
    }


@router.post("/dev-token")
async def dev_token():
    """
    Development-only endpoint to get a JWT without Google OAuth.
    Disabled when DEBUG=False.
    """
    if not settings.DEBUG:
        raise HTTPException(403, "Dev token only available in DEBUG mode")
    token = create_access_token({
        "email": "dev@woodpack.local",
        "name": "Dev User",
        "picture": "",
        "access_token": "",
        "refresh_token": "",
    })
    return {"access_token": token, "token_type": "bearer"}
