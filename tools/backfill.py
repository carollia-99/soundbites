"""Import a reviewed discovery candidate using the local library importer."""
from tools.library import main, require


def reviewed_record(record):
    reviews = record.get("appearance_reviews")
    require(isinstance(reviews, dict) and reviews, "Review at least one actual appearance")
    people = []
    for name, review in reviews.items():
        require(isinstance(review, dict) and isinstance(review.get("appears"), bool),
                f"Record an appearance decision for {name}")
        evidence = review.get("evidence")
        require(isinstance(evidence, str) and evidence.strip(), f"Record review evidence for {name}")
        if review["appears"]:
            people.append(name)
    require(people, "No actual appearances; leave this candidate pending")
    return {**record, "people": people}


if __name__ == "__main__":
    main(reviewed_record, __doc__)
