"""Import a reviewed discovery candidate using the local library importer."""
from tools.library import SITE, main, read_js, require


def reviewed_record(record, site=SITE):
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
    directory = read_js(site / "directory.js", "coverage")
    companies = affiliated_companies(people, directory)
    explicit = record.get("companies", [])
    require(isinstance(explicit, list) and all(isinstance(n, str) for n in explicit),
            "Use an array of names for companies")
    require(len(set(explicit)) == len(explicit), "Duplicate entry in companies")
    return {**record, "people": people, "companies": list(dict.fromkeys(explicit + companies))}


def affiliated_companies(people, directory):
    affiliations = {name: orgs for name, _, orgs, *_ in directory["people"]}
    companies = {name for name, *_ in directory["companies"]}
    return list(dict.fromkeys(org for person in people for org, _ in affiliations.get(person, [])
                              if org in companies))


if __name__ == "__main__":
    main(reviewed_record, __doc__)
