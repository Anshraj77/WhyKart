"""Vercel's WSGI entry point for the shared Flask app."""

from backend.app import create_app

app = create_app()
