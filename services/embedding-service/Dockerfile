# ResearchFlow embedding service (BGE-M3, m5-v1).
#
# This image contains the service code only. The pinned model directory
# (BAAI/bge-m3, revision 5617a9f6..., 1024 dimensions) must be mounted at
# /models/bge-m3. A missing model fails startup; the service never downloads or
# substitutes a model silently.
#
#   docker build -t researchflow-embedding:1.0.0 .
#
# CPU-only deployment: install the CPU wheel instead of the default CUDA wheel
# by building with `--build-arg TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu`.

FROM public.ecr.aws/docker/library/python:3.12-slim-bookworm

ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cu124

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN groupadd --gid 10001 embedding \
    && useradd --uid 10001 --gid embedding --create-home embedding

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir --index-url "$TORCH_INDEX_URL" torch \
    && pip install --no-cache-dir -r requirements.txt

COPY embedding_service ./embedding_service

USER embedding

EXPOSE 8001

HEALTHCHECK --interval=15s --timeout=5s --start-period=120s --retries=20 \
  CMD python -c "import json,urllib.request; d=json.load(urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=3)); raise SystemExit(0 if d.get('ready') else 1)"

CMD ["python", "-m", "embedding_service"]
