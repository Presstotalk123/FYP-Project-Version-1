"""Storage helpers for FTT task attachments, isolated from ER image storage."""

import uuid
from pathlib import Path

from fastapi import UploadFile

from app.config import settings


def save_task_file(upload: UploadFile) -> str:
    """Persist an uploaded attachment and return its opaque storage key."""
    extension = Path(upload.filename or "").suffix[:20]
    key = f"ftt-task-{uuid.uuid4().hex}{extension}"
    if settings.ER_STORAGE_PROVIDER.lower().strip() == "azure":
        try:
            from azure.storage.blob import BlobServiceClient
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("azure-storage-blob is required for Azure FTT file storage") from exc
        if settings.ER_AZURE_CONNECTION_STRING:
            service = BlobServiceClient.from_connection_string(settings.ER_AZURE_CONNECTION_STRING)
        elif settings.ER_AZURE_ACCOUNT_URL and settings.ER_AZURE_ACCOUNT_KEY:
            service = BlobServiceClient(settings.ER_AZURE_ACCOUNT_URL, credential=settings.ER_AZURE_ACCOUNT_KEY)
        else:
            raise RuntimeError("Azure Blob Storage credentials are not configured")
        container = service.get_container_client(settings.ER_AZURE_CONTAINER or "")
        blob = container.get_blob_client(key)
        upload.file.seek(0)
        blob.upload_blob(upload.file, overwrite=False)
        return key

    directory = Path(settings.ER_DIAGRAM_UPLOAD_PATH) / "ftt-task-files"
    directory.mkdir(parents=True, exist_ok=True)
    destination = directory / key
    upload.file.seek(0)
    with destination.open("wb") as target:
        target.write(upload.file.read())
    return key


def read_task_file(key: str) -> bytes:
    """Read an attachment by its opaque storage key."""
    safe_key = Path(key).name
    if safe_key != key:
        raise ValueError("Invalid task file key")
    if settings.ER_STORAGE_PROVIDER.lower().strip() == "azure":
        try:
            from azure.storage.blob import BlobServiceClient
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("azure-storage-blob is required for Azure FTT file storage") from exc
        if settings.ER_AZURE_CONNECTION_STRING:
            service = BlobServiceClient.from_connection_string(settings.ER_AZURE_CONNECTION_STRING)
        elif settings.ER_AZURE_ACCOUNT_URL and settings.ER_AZURE_ACCOUNT_KEY:
            service = BlobServiceClient(settings.ER_AZURE_ACCOUNT_URL, credential=settings.ER_AZURE_ACCOUNT_KEY)
        else:
            raise RuntimeError("Azure Blob Storage credentials are not configured")
        container = service.get_container_client(settings.ER_AZURE_CONTAINER or "")
        return container.get_blob_client(safe_key).download_blob().readall()

    path = Path(settings.ER_DIAGRAM_UPLOAD_PATH) / "ftt-task-files" / safe_key
    return path.read_bytes()


def save_ticket_file(upload: UploadFile) -> str:
    """Persist a ticket attachment in its own namespace and return its key."""
    extension = Path(upload.filename or "").suffix[:20]
    key = f"ftt-ticket-{uuid.uuid4().hex}{extension}"
    if settings.ER_STORAGE_PROVIDER.lower().strip() == "azure":
        try:
            from azure.storage.blob import BlobServiceClient
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("azure-storage-blob is required for Azure FTT file storage") from exc
        if settings.ER_AZURE_CONNECTION_STRING:
            service = BlobServiceClient.from_connection_string(settings.ER_AZURE_CONNECTION_STRING)
        elif settings.ER_AZURE_ACCOUNT_URL and settings.ER_AZURE_ACCOUNT_KEY:
            service = BlobServiceClient(settings.ER_AZURE_ACCOUNT_URL, credential=settings.ER_AZURE_ACCOUNT_KEY)
        else:
            raise RuntimeError("Azure Blob Storage credentials are not configured")
        container = service.get_container_client(settings.ER_AZURE_CONTAINER or "")
        upload.file.seek(0)
        container.get_blob_client(key).upload_blob(upload.file, overwrite=False)
        return key
    directory = Path(settings.ER_DIAGRAM_UPLOAD_PATH) / "ftt-ticket-files"
    directory.mkdir(parents=True, exist_ok=True)
    upload.file.seek(0)
    with (directory / key).open("wb") as target:
        target.write(upload.file.read())
    return key


def read_ticket_file(key: str) -> bytes:
    """Read a ticket attachment by its opaque storage key."""
    safe_key = Path(key).name
    if safe_key != key:
        raise ValueError("Invalid ticket file key")
    if settings.ER_STORAGE_PROVIDER.lower().strip() == "azure":
        try:
            from azure.storage.blob import BlobServiceClient
        except ImportError as exc:  # pragma: no cover
            raise RuntimeError("azure-storage-blob is required for Azure FTT file storage") from exc
        if settings.ER_AZURE_CONNECTION_STRING:
            service = BlobServiceClient.from_connection_string(settings.ER_AZURE_CONNECTION_STRING)
        elif settings.ER_AZURE_ACCOUNT_URL and settings.ER_AZURE_ACCOUNT_KEY:
            service = BlobServiceClient(settings.ER_AZURE_ACCOUNT_URL, credential=settings.ER_AZURE_ACCOUNT_KEY)
        else:
            raise RuntimeError("Azure Blob Storage credentials are not configured")
        container = service.get_container_client(settings.ER_AZURE_CONTAINER or "")
        return container.get_blob_client(safe_key).download_blob().readall()
    return (Path(settings.ER_DIAGRAM_UPLOAD_PATH) / "ftt-ticket-files" / safe_key).read_bytes()
