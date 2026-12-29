import logging

def process(message, client, extract):
    root = f"/internal/{message['org']}/{message['id']}/"
    response = client.post(root + "lease", json={})
    if response.status_code == 409:
        return
    ticket = response.raise_for_status().json(parse_float=str)
    job, lease = ticket["job"], ticket["lease"]

    def fetch(doc):
        return (
            client.post(root + "file", json={"lease": lease, "document": doc})
            .raise_for_status()
            .content
        )

    try:
        if job["kind"] == "EXTRACT":
            result = {
                "lines": extract(fetch(job["document_id"]), job["payload"]["media"])
            }
        else:
            from .render import render

            result = render(job["payload"], fetch)
    except (ValueError, SyntaxError) as error:
        logging.warning("Invalid input %s", type(error).__name__)
        result = {"error": "INVALID_DOCUMENT", "permanent": True}
    except Exception:
        logging.exception("Processing failed")
        result = {"error": "WORKER_FAILURE", "permanent": False}
    client.post(root + "result", json={"lease": lease, **result}).raise_for_status()


