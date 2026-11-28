"""Configure the local API before any test imports the application."""
import os

os.environ["DEV_MODE"] = "1"
os.environ["JOB_KEY"] = "test-key"
